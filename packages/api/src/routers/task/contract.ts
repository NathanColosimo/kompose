import { linkMetaSchema } from "@kompose/db/schema/link";
import {
  taskInsertSchema,
  taskPatternSchema,
  taskRecurrenceSchema,
  taskSelectSchema,
  taskStatusEnum,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import { instantSchema, plainDateSchema } from "@kompose/db/schema/temporal";
import { oc } from "@orpc/contract";
import type { Temporal } from "temporal-polyfill";
import z from "zod";
import { tagSelectSchemaWithIcon } from "../tag/contract";
import { taskIdSchema } from "./task-reference";

// Re-export types for frontend use (native app lacks @kompose/db dependency)
export type { LinkMeta } from "@kompose/db/schema/link";
export type { TaskRecurrence } from "@kompose/db/schema/task";

/** Scope for updating recurring tasks */
export const updateScopeSchema = z.enum(["this", "following"]);
export type UpdateScope = z.infer<typeof updateScopeSchema>;

/** Scope for deleting recurring tasks */
export const deleteScopeSchema = z.enum(["this", "following"]);
export type DeleteScope = z.infer<typeof deleteScopeSchema>;

const tagIdsSchema = z.array(z.uuidv7());
const tagsSchema = z.array(tagSelectSchemaWithIcon);

const legacy = { seriesMasterId: true, isException: true } as const;
export const taskSelectSchemaWithTags = taskSelectSchema.omit(legacy).extend({
  id: taskIdSchema,
  seriesId: z.uuidv7().nullable(),
  tags: tagsSchema,
});

export type TaskSelectDecoded = z.output<typeof taskSelectSchemaWithTags>;

/** The checklist convention of `@kompose/state/checklist`, for agents. */
const NOTES_FORMAT =
  'The task\'s notes. Its checklist is the run of Markdown task lines the notes start with, one per item: "- [ ] Oat milk", or "- [x] Oat milk" once done ("*" and "X" are read too). Other notes follow after a blank line. The first blank or non-item line ends the checklist, and task lines after it are part of the notes. To change an existing task\'s checklist, change only those first lines, and keep the rest as it is.';

const taskInsertSchemaWithTagIds = taskInsertSchema.extend({
  description: taskInsertSchema.shape.description.describe(NOTES_FORMAT),
  tagIds: tagIdsSchema.optional(),
});

const taskUpdateSchemaWithTagIds = taskUpdateSchema.extend({
  description: taskUpdateSchema.shape.description.describe(NOTES_FORMAT),
  tagIds: tagIdsSchema.optional(),
});

// Only the server records when a task was done.
const clientTaskInsertSchema = taskInsertSchemaWithTagIds.omit({
  ...legacy,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  userId: true,
});

export type ClientTaskInsertDecoded = z.output<typeof clientTaskInsertSchema>;

// A task's ID, owner and creation time never change through an update.
const editFields = taskUpdateSchemaWithTagIds
  .omit({
    ...legacy,
    completedAt: true,
    createdAt: true,
    id: true,
    userId: true,
  })
  .extend({
    updatedAt: taskUpdateSchema.shape.updatedAt.describe(
      "Leave out, so the task counts as updated now. Undoing a change passes the time the task had before it."
    ),
  });

export const datedRecurrenceSchema = taskRecurrenceSchema.refine(
  (rule) =>
    rule.until === undefined ||
    (rule.count === undefined && z.iso.date().safeParse(rule.until).success)
);

export const newSeriesSchema = clientTaskInsertSchema.extend({
  startDate: plainDateSchema,
  recurrence: datedRecurrenceSchema,
});

// Send only changed fields. Omit the end to keep the remaining count or
// end date, clear it to repeat forever, or clear the pattern to stop.
export const occurrencePatchSchema = editFields
  .omit({ recurrence: true })
  .extend({
    pattern: taskPatternSchema.nullable().optional(),
    end: z
      .union([
        z.strictObject({ count: z.int().positive().max(1000) }),
        z.strictObject({ until: z.iso.date() }),
      ])
      .nullable()
      .optional(),
  })
  .strict();

const clientTaskUpdateSchema = occurrencePatchSchema.extend({
  recurrence: datedRecurrenceSchema
    .nullable()
    .optional()
    .describe(
      "Set on a standalone task to make it repeat. For an occurrence use pattern and end with following scope."
    ),
});
export type TaskUpdateDecoded = z.output<typeof clientTaskUpdateSchema>;

const templateSchema = taskSelectSchemaWithTags.extend({
  startDate: plainDateSchema,
  recurrence: datedRecurrenceSchema,
});
const taskSnapshotSchema = z.object({
  standalone: z.array(taskSelectSchemaWithTags),
  series: z.array(
    z.object({
      template: templateSchema,
      exceptions: z.array(
        z.object({
          originalDate: plainDateSchema,
          task: taskSelectSchemaWithTags.nullable(),
        })
      ),
    })
  ),
});
export type TaskSnapshot = z.output<typeof taskSnapshotSchema>;

type TaskStatus = (typeof taskStatusEnum.enumValues)[number];

/**
 * What a write of `nextStatus` does to the `completedAt` of a task stored
 * with `status`. Only a status change moves it: done stamps `now`, anything
 * else clears it. The server and the apps' optimistic updates both spread
 * this into the task.
 */
export function completedAtChange(
  status: TaskStatus,
  nextStatus: TaskStatus | undefined,
  now: Temporal.Instant
): { completedAt?: Temporal.Instant | null } {
  if (nextStatus === undefined || nextStatus === status) {
    return {};
  }
  return { completedAt: nextStatus === "done" ? now : null };
}

const taskStatusSchema = z.enum(taskStatusEnum.enumValues);

export const listTasksParamsSchema = z.object({
  today: plainDateSchema
    .optional()
    .describe(
      "User's local date for choosing a representative all-day occurrence in an undated search. Defaults to UTC today."
    ),
  completedAtMax: instantSchema
    .describe(
      "Latest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-13T23:59:59.999999-05:00 for through the end of Dec 13. Only done tasks have one."
    )
    .nullable()
    .optional(),
  completedAtMin: instantSchema
    .describe(
      "Earliest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-07T00:00:00-05:00 for from the start of Dec 7. Only done tasks have one."
    )
    .nullable()
    .optional(),
  dueDateMax: plainDateSchema
    .describe("Latest due date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  dueDateMin: plainDateSchema
    .describe("Earliest due date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  limit: z
    .int()
    .min(1)
    .max(500)
    .describe("Maximum number of tasks to return, newest created first.")
    .nullable()
    .optional(),
  query: z
    .string()
    .trim()
    .describe("Case-insensitive text to match in the title or description.")
    .nullable()
    .optional(),
  startDateMax: plainDateSchema
    .describe("Latest start date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  startDateMin: plainDateSchema
    .describe("Earliest start date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  status: z
    .array(taskStatusSchema)
    .describe("Only tasks with one of these statuses.")
    .nullable()
    .optional(),
  tagIds: z
    .array(z.uuidv7())
    .describe("Only tasks that have at least one of these tag IDs.")
    .nullable()
    .optional(),
});

export const listTasksInputSchema = z
  .object({
    params: listTasksParamsSchema.optional(),
  })
  .optional();

const taskNotFound = { NOT_FOUND: { message: "Task not found." } };

export const listTasks = oc
  .input(listTasksInputSchema)
  .output(z.array(taskSelectSchemaWithTags));

export const createTask = oc
  .errors({ BAD_REQUEST: {} })
  .input(clientTaskInsertSchema)
  .output(z.array(taskSelectSchemaWithTags));

export const updateTask = oc
  .errors({ BAD_REQUEST: {}, ...taskNotFound })
  .input(
    z.object({
      id: taskIdSchema,
      /** Scope for recurring tasks: this (single), following (this + future) */
      scope: updateScopeSchema,
      task: clientTaskUpdateSchema,
    })
  )
  .output(z.array(taskSelectSchemaWithTags));

export const deleteTask = oc
  .errors({ BAD_REQUEST: {}, ...taskNotFound })
  .input(
    z.object({
      id: taskIdSchema,
      /** Scope for recurring tasks: this (single), following (this + future) */
      scope: deleteScopeSchema,
    })
  )
  .output(z.null());

export const getTask = oc
  .errors(taskNotFound)
  .input(z.object({ id: taskIdSchema }))
  .output(taskSelectSchemaWithTags);

export const parseLink = oc
  .errors({
    UNPROCESSABLE_CONTENT: { message: "Couldn't load details for this link." },
  })
  .input(z.object({ url: z.string().url() }))
  .output(linkMetaSchema);

export const taskContract = {
  snapshot: oc.input(z.object({}).optional()).output(taskSnapshotSchema),
  create: createTask,
  delete: deleteTask,
  get: getTask,
  list: listTasks,
  parseLink,
  update: updateTask,
};

export type TaskListParams = z.infer<typeof listTasksParamsSchema>;
