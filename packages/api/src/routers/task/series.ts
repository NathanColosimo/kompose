import { Database } from "@kompose/db";
import { tagTable, taskTagTable } from "@kompose/db/schema/tag";
import { taskTable } from "@kompose/db/schema/task";
import { and, eq, gt, gte, inArray, sql } from "drizzle-orm";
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
  startDate: Temporal.PlainDate;
};
type FollowingPatch = z.output<typeof occurrencePatchSchema>;
type Patch = Omit<FollowingPatch, "pattern" | "end">;

export const databaseErrors = {
  EffectDrizzleQueryError: Effect.die,
  SqlError: Effect.die,
};

export const setTags = Effect.fn("TaskSeries.setTags")(function* (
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

function isSlot(template: Template, date: Temporal.PlainDate) {
  return (
    taskDates(template, { from: date, to: date.add({ days: 1 }) }).length > 0
  );
}

function snapshot(template: Template, date: Temporal.PlainDate) {
  const offset = template.dueDate
    ? template.startDate.until(template.dueDate)
    : null;
  return occurrenceAt(template, date, offset);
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
    originalDate,
    ...values,
    skipped: change === null,
    ...completedAtChange(
      existing?.status ?? "todo",
      values.status,
      Temporal.Now.instant()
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
    try: () => firstTaskDate(input),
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
    scope: "this" | "following";
    change: z.input<typeof occurrencePatchSchema> | null;
  }
) {
  const ref = taskReference.safeParse(input.id);
  if (!(ref.success && "seriesId" in ref.data)) {
    return yield* new TaskNotFoundError({ taskId: input.id });
  }
  const { seriesId, originalDate } = ref.data;
  const parsed = occurrencePatchSchema.nullable().safeParse(input.change);
  if (
    !parsed.success ||
    (parsed.data?.pattern === null && parsed.data.end !== undefined) ||
    (parsed.data?.startDate === null && parsed.data.pattern !== null) ||
    (input.scope === "this" &&
      (parsed.data?.pattern !== undefined || parsed.data?.end !== undefined))
  ) {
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
              eq(taskTable.originalDate, originalDate)
            )
          );
        if (selected?.skipped) {
          return yield* new TaskNotFoundError({ taskId: input.id });
        }
        if (input.scope === "following") {
          return yield* splitSeries(
            tx,
            template,
            originalDate,
            selected,
            parsed.data
          );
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

const weekdays = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;

function remainingRule(
  template: Template,
  date: Temporal.PlainDate,
  change: FollowingPatch,
  anchor: Temporal.PlainDate
) {
  const { count, until, ...original } = template.recurrence;
  const rule: Template["recurrence"] = {
    ...(change.pattern ?? original),
    ...change.end,
  };
  const { startDate } = template;
  if (change.end === undefined) {
    if (until) {
      rule.until = until;
    }
    if (count) {
      rule.count =
        count - taskDates(template, { from: startDate, to: date }).length;
    }
  }
  if (change.pattern) {
    if (
      rule.freq === "YEARLY" &&
      original.freq === "YEARLY" &&
      anchor.equals(date)
    ) {
      rule.byMonthDay ??= original.byMonthDay ?? startDate.day;
    }
    return rule;
  }
  if (!date.equals(anchor)) {
    if (rule.freq === "WEEKLY") {
      const shift = anchor.dayOfWeek - date.dayOfWeek;
      rule.byDay = rule.byDay.map(
        (day) => weekdays[(weekdays.indexOf(day) + shift + 7) % 7] ?? day
      );
    }
    if (rule.freq === "MONTHLY" || rule.freq === "YEARLY") {
      rule.byMonthDay = anchor.day;
    }
  } else if (rule.freq === "YEARLY") {
    rule.byMonthDay ??= startDate.day;
  }
  return rule;
}

const splitSeries = Effect.fn("TaskSeries.split")(function* (
  tx: Transaction,
  template: Template,
  date: Temporal.PlainDate,
  selected: Row | undefined,
  change: FollowingPatch | null
) {
  const tail = and(
    eq(taskTable.seriesId, template.id),
    gte(taskTable.originalDate, date)
  );
  let result: string | null = null;
  if (change) {
    const { pattern, end, ...patch } = change;
    result =
      pattern === null
        ? yield* saveOccurrence(tx, template, date, selected, patch)
        : yield* replaceTail(tx, template, date, selected, change);

    // Only unmatched exceptions remain on the old tail. Preserve edits
    // as standalone tasks and forget skips that no longer have a slot.
    yield* tx.delete(taskTable).where(and(tail, eq(taskTable.skipped, true)));
    yield* tx
      .update(taskTable)
      .set({ seriesId: null, originalDate: null })
      .where(tail);
  } else {
    yield* tx.delete(taskTable).where(tail);
  }

  if (firstTaskDate(template)?.equals(date)) {
    yield* tx.delete(taskTable).where(eq(taskTable.id, template.id));
  } else {
    const { count: _count, ...rule } = template.recurrence;
    yield* tx
      .update(taskTable)
      .set({
        recurrence: { ...rule, until: date.subtract({ days: 1 }).toString() },
      })
      .where(eq(taskTable.id, template.id));
  }
  return result;
});

const replaceTail = Effect.fn("TaskSeries.replaceTail")(function* (
  tx: Transaction,
  template: Template,
  date: Temporal.PlainDate,
  selected: Row | undefined,
  change: FollowingPatch
) {
  const { pattern, end, ...patch } = change;
  const { status, updatedAt, tagIds, startDate, dueDate, ...fields } = patch;
  const anchor = startDate ?? date;
  const actual = startDate ?? selected?.startDate ?? date;
  const offset = dueDate ? actual.until(dueDate) : null;
  const defaults = snapshot(template, anchor);
  const { template: next, first } = yield* insertSeries(tx, template.userId, {
    ...defaults,
    ...fields,
    tagIds: tagIds ?? (yield* readTags(tx, template.id)),
    recurrence: remainingRule(template, date, change, anchor),
    dueDate:
      dueDate === undefined ? defaults.dueDate : offset && anchor.add(offset),
  });

  // An explicit move reserves its target. If a pattern removes the
  // selected day, a saved edit survives as a standalone task instead.
  const ownsFirst = anchor.equals(first);
  let result = ownsFirst
    ? taskReference.encode({ seriesId: next.id, originalDate: first })
    : null;
  if (selected || (status && status !== "todo")) {
    if (ownsFirst) {
      yield* saveOccurrence(tx, next, first, selected, patch);
    } else {
      result = yield* saveOccurrence(tx, template, date, selected, patch);
    }
  }

  const others = yield* tx
    .select({
      id: taskTable.id,
      originalDate: taskTable.originalDate,
      skipped: taskTable.skipped,
    })
    .from(taskTable)
    .where(
      and(eq(taskTable.seriesId, template.id), gt(taskTable.originalDate, date))
    );
  const carried = others.filter(
    ({ originalDate }) =>
      originalDate && !originalDate.equals(anchor) && isSlot(next, originalDate)
  );
  if (carried.length) {
    yield* tx
      .update(taskTable)
      .set({
        ...fields,
        seriesId: next.id,
        dueDate: offset
          ? sql`${taskTable.startDate} + ${offset.days}::int`
          : dueDate,
      })
      .where(
        inArray(
          taskTable.id,
          carried.map((row) => row.id)
        )
      );
    if (tagIds) {
      yield* setTags(
        tx,
        template.userId,
        carried.filter((row) => !row.skipped).map((row) => row.id),
        tagIds
      );
    }
  }
  return result;
});

export const repeatStandalone = Effect.fn("TaskSeries.repeatStandalone")(
  function* (
    tx: Transaction,
    row: Row,
    recurrence: Template["recurrence"],
    patch: Patch
  ) {
    const { tagIds, status, ...fields } = patch;
    const { startDate } = { ...row, ...fields };
    if (!startDate) {
      return yield* new InvalidTaskError({
        message: "Recurring tasks need a start date.",
      });
    }
    const { template, first } = yield* insertSeries(tx, row.userId, {
      title: row.title,
      description: row.description,
      durationMinutes: row.durationMinutes,
      links: row.links,
      startTime: row.startTime,
      dueDate: row.dueDate,
      ...fields,
      startDate,
      recurrence,
      tagIds: tagIds ?? (yield* readTags(tx, row.id)),
    });
    const where = eq(taskTable.id, row.id);
    if ((status ?? row.status) === "todo") {
      yield* tx.delete(taskTable).where(where);
    } else {
      yield* saveOccurrence(tx, template, first, row, {
        ...patch,
        ...snapshot(template, first),
      });
    }
    return taskReference.encode({ seriesId: template.id, originalDate: first });
  }
);
