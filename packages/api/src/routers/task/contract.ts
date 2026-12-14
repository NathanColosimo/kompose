import { linkMetaSchema } from "@kompose/db/schema/link";
import {
  taskInsertSchema,
  taskSelectSchema,
  taskStatusEnum,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import { taskBlockSelectSchema } from "@kompose/db/schema/task-block";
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
  blocks: z
    .array(taskBlockSelectSchema)
    .describe(
      "The task's scheduled blocks, earliest first. Empty unless the task is split; then startDate, startTime and durationMinutes mirror its next open block."
    ),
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

// Only the server records when a task was done.
const clientTaskInsertSchema = taskInsertSchemaWithTagIds.omit({
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  userId: true,
});

// A task's ID, owner and creation time never change through an update.
const clientTaskUpdateSchema = taskUpdateSchemaWithTagIds
  .omit({
    completedAt: true,
    createdAt: true,
    id: true,
    // Set by the server when it makes or splits a series.
    seriesMasterId: true,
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

export const taskBlockCodec = taskBlockSelectSchema.extend({
  startDate: plainDateCodec,
  startTime: plainTimeCodec,
});

export type TaskBlockDecoded = z.output<typeof taskBlockCodec>;

/**
 * Task select codec with Temporal types for date/time fields.
 * Used for output contracts - decodes string dates to Temporal objects.
 * Note: recurrence stays as-is (already typed correctly from schema)
 */
export const taskSelectCodec = taskSelectSchemaWithTags.extend({
  blocks: z.array(taskBlockCodec),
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
    .describe(
      "Latest start date to include (YYYY-MM-DD). A split task is included when any of its blocks is in range."
    )
    .nullable()
    .optional(),
  startDateMin: z.iso
    .date()
    .describe(
      "Earliest start date to include (YYYY-MM-DD). A split task is included when any of its blocks is in range."
    )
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
  .errors({ BAD_REQUEST: {}, ...taskNotFound })
  .input(
    z.object({
      id: z.uuidv7(),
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

export const blockSlotSchema = z.object({
  durationMinutes: z.int().min(1).describe("Length in minutes."),
  startDate: plainDateCodec.describe("Local date, YYYY-MM-DD."),
  startTime: plainTimeCodec.describe("Local start time, HH:mm:ss."),
});

const workedMinutesSchema = z
  .int()
  .min(0)
  .describe("Minutes the user worked in the block; 0 means they didn't.");

const taskBlockErrors = { BAD_REQUEST: {}, ...taskNotFound };
const blockNotFound = { NOT_FOUND: { message: "Block not found." } };

export const splitTaskInput = z.object({
  blocks: z.array(blockSlotSchema).min(2).max(50),
  taskId: z.uuidv7(),
});

export const splitTask = oc
  .errors(taskBlockErrors)
  .input(splitTaskInput)
  .output(taskSelectSchemaWithTags);

export const addTaskBlockInput = z.object({
  block: blockSlotSchema,
  confirmBlock: z
    .object({
      blockId: z
        .uuidv7()
        .nullable()
        .describe(
          "The unconfirmed block the user worked in, usually the open one the task's startDate and startTime show; null for the timed slot of a task not split yet."
        ),
      workedMinutes: workedMinutesSchema,
    })
    .optional()
    .describe(
      "Confirms a block first with the minutes worked. Refused if it is already confirmed (a retried request) or, for null, the task is already split. Leave out to add the block alone."
    ),
  taskId: z.uuidv7(),
});

export const addTaskBlock = oc
  .errors(taskBlockErrors)
  .input(addTaskBlockInput)
  .output(taskSelectSchemaWithTags);

export const updateTaskBlockInput = z.object({
  block: blockSlotSchema
    .extend({
      workedMinutes: workedMinutesSchema
        .nullable()
        .describe(
          "Minutes the user worked in the block; 0 means they didn't, null makes it unconfirmed again."
        ),
    })
    .partial(),
  blockId: z.uuidv7(),
});

export const updateTaskBlock = oc
  .errors({ BAD_REQUEST: {}, ...blockNotFound })
  .input(updateTaskBlockInput)
  .output(taskSelectSchemaWithTags);

export type SplitTaskInput = z.output<typeof splitTaskInput>;
export type AddTaskBlockInput = z.output<typeof addTaskBlockInput>;
export type UpdateTaskBlockInput = z.output<typeof updateTaskBlockInput>;

export const deleteTaskBlock = oc
  .errors({ BAD_REQUEST: {}, ...blockNotFound })
  .input(z.object({ blockId: z.uuidv7() }))
  .output(taskSelectSchemaWithTags);

export const parseLink = oc
  .errors({
    UNPROCESSABLE_CONTENT: { message: "Couldn't load details for this link." },
  })
  .input(z.object({ url: z.string().url() }))
  .output(linkMetaSchema);

export const taskContract = {
  addBlock: addTaskBlock,
  create: createTask,
  delete: deleteTask,
  deleteBlock: deleteTaskBlock,
  get: getTask,
  list: listTasks,
  parseLink,
  split: splitTask,
  update: updateTask,
  updateBlock: updateTaskBlock,
};

export type TaskListParams = z.infer<typeof listTasksParamsSchema>;
