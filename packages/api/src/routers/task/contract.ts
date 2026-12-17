import { linkMetaSchema } from "@kompose/db/schema/link";
import {
  taskInsertSchema,
  taskSelectSchema,
  taskStatusEnum,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import { oc } from "@orpc/contract";
import z from "zod";
import {
  instantCodec,
  plainDateCodec,
  plainTimeCodec,
} from "../../lib/temporal-codecs";
import { tagSelectSchemaWithIcon } from "../tag/contract";

// Re-export types for frontend use (native app lacks @kompose/db dependency)
export type { LinkMeta } from "@kompose/db/schema/link";
export type { TaskRecurrence } from "@kompose/db/schema/task";

// ============================================================================
// SCOPE ENUMS (for recurring task operations)
// ============================================================================

/** Scope for updating recurring tasks */
export const updateScopeSchema = z.enum(["this", "following"]);
export type UpdateScope = z.infer<typeof updateScopeSchema>;

/** Scope for deleting recurring tasks */
export const deleteScopeSchema = z.enum(["this", "following"]);
export type DeleteScope = z.infer<typeof deleteScopeSchema>;

const tagIdsSchema = z.array(z.uuidv7());
const tagsSchema = z.array(tagSelectSchemaWithIcon);

export const taskSelectSchemaWithTags = taskSelectSchema.extend({
  tags: tagsSchema,
});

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

// Only the server records when a task was done, and places a subtask: last
// when it's added, then by `tasks.reorderSubtasks`.
const clientTaskInsertSchema = taskInsertSchemaWithTagIds.omit({
  completedAt: true,
  createdAt: true,
  subtaskPosition: true,
  updatedAt: true,
  userId: true,
});

// A task's ID, owner, creation time and series never change through an
// update; the server sets `seriesMasterId` when it makes or splits a series.
const clientTaskUpdateSchema = taskUpdateSchemaWithTagIds
  .omit({
    completedAt: true,
    createdAt: true,
    id: true,
    seriesMasterId: true,
    subtaskPosition: true,
    userId: true,
  })
  .extend({
    updatedAt: z.iso
      .datetime()
      .describe(
        "Leave out, so the task counts as updated now. Undoing a change passes the time the task had before it."
      )
      .optional(),
  });

type TaskStatus = (typeof taskStatusEnum.enumValues)[number];

/**
 * What a write of `nextStatus` does to the `completedAt` of a task stored
 * with `status`. Only a status change moves it: done stamps `now`, anything
 * else clears it. The server and the apps' optimistic updates both spread
 * this into the task.
 */
export function completedAtChange<T>(
  status: TaskStatus,
  nextStatus: TaskStatus | undefined,
  now: T
): { completedAt?: T | null } {
  if (nextStatus === undefined || nextStatus === status) {
    return {};
  }
  return { completedAt: nextStatus === "done" ? now : null };
}

// ============================================================================
// SELECT CODEC (for API responses - decodes strings to Temporal)
// ============================================================================

/**
 * Task select codec with Temporal types for date/time fields.
 * Used for output contracts - decodes string dates to Temporal objects.
 * Note: recurrence stays as-is (already typed correctly from schema)
 */
export const taskSelectCodec = taskSelectSchemaWithTags.extend({
  completedAt: instantCodec.nullable(),
  createdAt: instantCodec,
  dueDate: plainDateCodec.nullable(),
  startDate: plainDateCodec.nullable(),
  startTime: plainTimeCodec.nullable(),
  updatedAt: instantCodec,
  // seriesMasterId, recurrence, isException are already correctly typed from schema
});

/** Task type with Temporal date/time fields (decoded from API) */
export type TaskSelectDecoded = z.output<typeof taskSelectCodec>;

// ============================================================================
// UPDATE CODEC (for client-side encoding)
// ============================================================================

/**
 * Task update codec with Temporal types.
 * Use on client to encode Temporal → strings before API call.
 * - z.input = string types (for API)
 * - z.output = Temporal types (for app use)
 * - schema.encode(temporalData) = converts to strings for API
 */
export const taskUpdateCodec = clientTaskUpdateSchema.extend({
  dueDate: plainDateCodec.nullable().optional(),
  startDate: plainDateCodec.nullable().optional(),
  startTime: plainTimeCodec.nullable().optional(),
  updatedAt: instantCodec.optional(),
});

export type TaskUpdateDecoded = z.output<typeof taskUpdateCodec>;

// ============================================================================
// INSERT CODEC (for client-side encoding)
// ============================================================================

/**
 * Task insert codec with Temporal types. Omits userId (added server-side).
 * Use on client to encode Temporal → strings before API call.
 * - z.input = string types (for API)
 * - z.output = Temporal types (for app use)
 * - schema.encode(temporalData) = converts to strings for API
 */
export const clientTaskInsertCodec = clientTaskInsertSchema.extend({
  dueDate: plainDateCodec.nullable().optional(),
  startDate: plainDateCodec.nullable().optional(),
  startTime: plainTimeCodec.nullable().optional(),
});

export type ClientTaskInsertDecoded = z.output<typeof clientTaskInsertCodec>;

// ============================================================================
// API CONTRACTS (use base string schemas - no Temporal transformations)
// ============================================================================

const taskStatusSchema = z.enum(taskStatusEnum.enumValues);

export const listTasksParamsSchema = z.object({
  completedAtMax: z.iso
    .datetime({ offset: true })
    .describe(
      "Latest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-13T23:59:59.999999-05:00 for through the end of Dec 13. Only done tasks have one."
    )
    .nullable()
    .optional(),
  completedAtMin: z.iso
    .datetime({ offset: true })
    .describe(
      "Earliest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-07T00:00:00-05:00 for from the start of Dec 7. Only done tasks have one."
    )
    .nullable()
    .optional(),
  dueDateMax: z.iso
    .date()
    .describe("Latest due date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  dueDateMin: z.iso
    .date()
    .describe("Earliest due date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  parentTaskId: z
    .uuidv7()
    .describe("Only subtasks of this task.")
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
  startDateMax: z.iso
    .date()
    .describe("Latest start date to include (YYYY-MM-DD).")
    .nullable()
    .optional(),
  startDateMin: z.iso
    .date()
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

/** API returns string types - decode on client with taskSelectCodec */
export const listTasks = oc
  .input(listTasksInputSchema)
  .output(z.array(taskSelectSchemaWithTags));

export const createTask = oc
  .errors({ BAD_REQUEST: {} })
  .input(clientTaskInsertSchema)
  .output(z.array(taskSelectSchemaWithTags)); // Returns array (single for non-recurring, multiple for recurring)

export const updateTask = oc
  .errors({
    BAD_REQUEST: {},
    ...taskNotFound,
    SUBTASKS_OUTSIDE_PARENT: {
      data: z.object({
        subtasks: z.array(z.object({ id: z.string(), title: z.string() })),
      }),
      message:
        "The new dates would leave subtasks outside them. Move the subtasks inside, or keep the old dates.",
      status: 400,
    },
  })
  .input(
    z.object({
      completeOpenSubtasks: z
        .boolean()
        .describe(
          "When the task ends up done, also mark its unfinished subtasks done. Without it, subtasks keep their status."
        )
        .optional(),
      id: z.uuidv7(),
      moveSubtasksInside: z
        .boolean()
        .describe(
          "When new dates would leave subtasks outside the task's dates, move those subtasks' dates inside instead of refusing the update. A timed subtask keeps its time and length when a day inside fits it; one too long for the days left is shortened to end at midnight after the due day."
        )
        .optional(),
      /** Scope for recurring tasks: this (single), following (this + future) */
      scope: updateScopeSchema,
      task: clientTaskUpdateSchema,
    })
  )
  .output(z.array(taskSelectSchemaWithTags)); // Returns array since "following" can update multiple

export const deleteTask = oc
  .input(
    z.object({
      id: z.uuidv7(),
      /** Scope for recurring tasks: this (single), following (this + future) */
      scope: deleteScopeSchema,
    })
  )
  .output(z.null());

export const getTask = oc
  .errors(taskNotFound)
  .input(z.object({ id: z.uuidv7() }))
  .output(taskSelectSchemaWithTags);

export const reorderSubtasks = oc
  .errors({ BAD_REQUEST: {} })
  .input(
    z.object({
      parentTaskId: z.uuidv7(),
      subtaskIds: z
        .array(z.uuidv7())
        .describe(
          "The parent's subtasks in their new order. Subtasks left out keep their order after these."
        ),
    })
  )
  .output(z.array(taskSelectSchemaWithTags)); // Every subtask of the parent, in order

export const parseLink = oc
  .errors({
    UNPROCESSABLE_CONTENT: { message: "Couldn't load details for this link." },
  })
  .input(z.object({ url: z.string().url() }))
  .output(linkMetaSchema);

export const taskContract = {
  create: createTask,
  delete: deleteTask,
  get: getTask,
  list: listTasks,
  parseLink,
  reorderSubtasks,
  update: updateTask,
};

export type TaskListParams = z.infer<typeof listTasksParamsSchema>;
