import { Database } from "@kompose/db";
import { tagTable, taskTagTable } from "@kompose/db/schema/tag";
import { taskTable } from "@kompose/db/schema/task";
import { and, eq, inArray } from "drizzle-orm";
import type { Context } from "effect";
import { Effect } from "effect";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import type z from "zod";
import {
  completedAtChange,
  newSeriesSchema,
  occurrencePatchSchema,
} from "./contract";
import { InvalidTaskError, TaskNotFoundError } from "./errors";
import { firstTaskDate, occurrenceAt, taskDates } from "./occurrences";
import { taskReference } from "./task-reference";

type Transaction = Parameters<
  Parameters<Context.Service.Shape<typeof Database>["transaction"]>[0]
>[0];
type Row = typeof taskTable.$inferSelect;
type Template = Row & {
  recurrence: NonNullable<Row["recurrence"]>;
  startDate: string;
};
type Patch = z.output<typeof occurrencePatchSchema>;

const databaseErrors = {
  EffectDrizzleQueryError: Effect.die,
  SqlError: Effect.die,
};

const setTags = Effect.fn("TaskSeries.setTags")(function* (
  tx: Transaction,
  userId: string,
  taskIds: string[],
  ids: string[]
) {
  if (!taskIds.length) {
    return;
  }
  const unique = [...new Set(ids)];
  yield* tx.delete(taskTagTable).where(inArray(taskTagTable.taskId, taskIds));
  if (!unique.length) {
    return;
  }
  const owned = yield* tx
    .select({ id: tagTable.id })
    .from(tagTable)
    .where(and(eq(tagTable.userId, userId), inArray(tagTable.id, unique)));
  if (owned.length !== unique.length) {
    return yield* new InvalidTaskError({
      message: "One or more tags are unavailable.",
    });
  }
  yield* tx
    .insert(taskTagTable)
    .values(
      taskIds.flatMap((taskId) => unique.map((tagId) => ({ taskId, tagId })))
    );
});

const readTags = (tx: Transaction, id: string) =>
  tx
    .select({ id: taskTagTable.tagId })
    .from(taskTagTable)
    .where(eq(taskTagTable.taskId, id))
    .pipe(Effect.map((rows) => rows.map((r) => r.id)));

function isTemplate(row: Row | undefined): row is Template {
  return !!(row?.startDate && row.recurrence);
}

function schedule(template: Template) {
  return {
    recurrence: template.recurrence,
    startDate: Temporal.PlainDate.from(template.startDate),
  };
}

function isSlot(template: Template, date: Temporal.PlainDate) {
  return (
    taskDates(schedule(template), { from: date, to: date.add({ days: 1 }) })
      .length > 0
  );
}

function snapshot(template: Template, date: Temporal.PlainDate) {
  const offset = template.dueDate
    ? Temporal.PlainDate.from(template.startDate).until(template.dueDate)
    : null;
  const task = occurrenceAt(template, date, offset);
  return {
    ...task,
    startDate: date.toString(),
    dueDate: task.dueDate?.toString() ?? null,
  };
}

const saveOccurrence = Effect.fn("TaskSeries.saveOccurrence")(function* (
  tx: Transaction,
  template: Template,
  originalDate: Temporal.PlainDate,
  existing: Row | undefined,
  change: Patch | null
) {
  const { tagIds, ...values } = change ?? {};
  const update = {
    seriesId: template.id,
    originalDate: originalDate.toString(),
    ...values,
    skipped: change === null,
    ...completedAtChange(
      existing?.status ?? "todo",
      values.status,
      new Date().toISOString()
    ),
  };
  if (existing) {
    yield* tx
      .update(taskTable)
      .set(update)
      .where(eq(taskTable.id, existing.id));
    if (tagIds) {
      yield* setTags(tx, existing.userId, [existing.id], tagIds);
    }
    return existing.id;
  }
  const task = {
    id: uuidv7(),
    userId: template.userId,
    ...snapshot(template, originalDate),
    ...update,
  };
  yield* tx.insert(taskTable).values(task);
  if (change) {
    yield* setTags(
      tx,
      task.userId,
      [task.id],
      tagIds ?? (yield* readTags(tx, template.id))
    );
  }
  return task.id;
});

const insertSeries = Effect.fn("TaskSeries.insert")(function* (
  tx: Transaction,
  userId: string,
  input: z.output<typeof newSeriesSchema>
) {
  const { tagIds, status, ...values } = input;
  const first = yield* Effect.try({
    try: () =>
      firstTaskDate({
        recurrence: input.recurrence,
        startDate: Temporal.PlainDate.from(input.startDate),
      }),
    catch: () => new InvalidTaskError({ message: "Invalid recurrence rule." }),
  });
  if (!first) {
    return yield* new InvalidTaskError({
      message: "The rule produces no occurrences.",
    });
  }
  const [template] = yield* tx
    .insert(taskTable)
    .values({ ...values, id: uuidv7(), userId })
    .returning();
  if (!isTemplate(template)) {
    return yield* Effect.die("Missing inserted series");
  }
  if (tagIds) {
    yield* setTags(tx, template.userId, [template.id], tagIds);
  }
  if (status && status !== "todo") {
    yield* saveOccurrence(tx, template, first, undefined, { status });
  }
  return { template, first };
});

export const createSeries = Effect.fn("TaskSeries.create")(function* (
  userId: string,
  input: z.input<typeof newSeriesSchema>
) {
  const parsed = newSeriesSchema.safeParse(input);
  if (!parsed.success) {
    return yield* new InvalidTaskError({ message: "Invalid recurring task." });
  }
  const db = yield* Database;
  const { template, first } = yield* db
    .transaction((tx) => insertSeries(tx, userId, parsed.data))
    .pipe(Effect.catchTags(databaseErrors));
  return {
    seriesId: template.id,
    id: taskReference.encode({ seriesId: template.id, originalDate: first }),
  };
});

/** Return the selected task's new ID, or null when its slot was removed. */
export const changeOccurrence = Effect.fn("TaskSeries.change")(function* (
  userId: string,
  input: {
    id: string;
    scope: "this";
    change: Patch | null;
  }
) {
  const ref = taskReference.safeParse(input.id);
  if (!(ref.success && "seriesId" in ref.data)) {
    return yield* new TaskNotFoundError({ taskId: input.id });
  }
  const { seriesId, originalDate } = ref.data;
  const parsed = occurrencePatchSchema.nullable().safeParse(input.change);
  if (!parsed.success || parsed.data?.startDate === null) {
    return yield* new InvalidTaskError({ message: "Invalid task edit." });
  }
  const db = yield* Database;
  return yield* db
    .transaction((tx) =>
      Effect.gen(function* () {
        // All edits lock the template first. A split can invalidate a reference
        // while a concurrent completion is waiting for this lock.
        const [template] = yield* tx
          .select()
          .from(taskTable)
          .where(
            and(
              eq(taskTable.userId, userId),
              eq(taskTable.templateId, seriesId)
            )
          )
          .for("update");
        if (!(isTemplate(template) && isSlot(template, originalDate))) {
          return yield* new TaskNotFoundError({ taskId: input.id });
        }
        const [selected] = yield* tx
          .select()
          .from(taskTable)
          .where(
            and(
              eq(taskTable.seriesId, seriesId),
              eq(taskTable.originalDate, originalDate.toString())
            )
          );
        if (selected?.skipped) {
          return yield* new TaskNotFoundError({ taskId: input.id });
        }
        yield* saveOccurrence(
          tx,
          template,
          originalDate,
          selected,
          parsed.data
        );
        return parsed.data ? input.id : null;
      })
    )
    .pipe(Effect.catchTags(databaseErrors));
});
