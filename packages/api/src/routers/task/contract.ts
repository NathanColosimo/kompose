import { linkMetaSchema } from "@kompose/db/schema/link";
import {
  TASK_ALERTS,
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
import { SORT_KEY_PATTERN } from "./order";

// Re-export types for frontend use (native app lacks @kompose/db dependency)
export type { LinkMeta } from "@kompose/db/schema/link";
export type { TaskRecurrence } from "@kompose/db/schema/task";
export { TASK_ALERTS } from "@kompose/db/schema/task";
export type TaskAlert = (typeof TASK_ALERTS)[number];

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

const alertSchema = z
  .enum(TASK_ALERTS)
  .describe(
    'When the user\'s phone alerts for a task that has a start time: "none", or how many minutes before the start ("0" is at the start). Null leaves it to the phone\'s own setting.'
  )
  .nullable()
  .optional();

const taskInsertSchemaWithTagIds = taskInsertSchema.extend({
  alert: alertSchema,
  tagIds: tagIdsSchema.optional(),
});

const taskUpdateSchemaWithTagIds = taskUpdateSchema.extend({
  alert: alertSchema,
  tagIds: tagIdsSchema.optional(),
});

// A new task has no place of its own yet: it sorts as the newest.
const clientTaskInsertSchema = taskInsertSchemaWithTagIds.omit({
  createdAt: true,
  sortKey: true,
  updatedAt: true,
  userId: true,
});

// A task's ID and owner never change through an update.
const clientTaskUpdateSchema = taskUpdateSchemaWithTagIds
  .omit({
    createdAt: true,
    id: true,
    updatedAt: true,
    userId: true,
  })
  .extend({
    sortKey: z
      .string()
      .regex(SORT_KEY_PATTERN)
      .describe(
        "Leave out, unless putting the task at a place of its own in lists ordered by hand: letters and digits, the smaller sorting first (see `keyBetween`). Null puts it back where its creation time sorts."
      )
      .nullable()
      .optional(),
  });

// ============================================================================
// SELECT CODEC (for API responses - decodes strings to Temporal)
// ============================================================================

/**
 * Task select codec with Temporal types for date/time fields.
 * Used for output contracts - decodes string dates to Temporal objects.
 * Note: recurrence stays as-is (already typed correctly from schema)
 */
export const taskSelectCodec = taskSelectSchemaWithTags.extend({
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
  update: updateTask,
};

export type TaskListParams = z.infer<typeof listTasksParamsSchema>;
