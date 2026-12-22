import { linkMetaSchema } from "@kompose/db/schema/link";
import {
  taskInsertSchema,
  taskSelectSchema,
  taskStatusEnum,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import { instantSchema, plainDateSchema } from "@kompose/db/schema/temporal";
import { oc } from "@orpc/contract";
import type { Temporal } from "temporal-polyfill";
import z from "zod";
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

export type Task = z.output<typeof taskSelectSchemaWithTags>;

/** The checklist convention of `@kompose/state/checklist`, for agents. */
const NOTES_FORMAT =
  'The task\'s notes. Its checklist is the run of Markdown task lines the notes start with, one per item: "- [ ] Oat milk", or "- [x] Oat milk" once done ("*" and "X" are read too). Other notes follow after a blank line. The first blank or non-item line ends the checklist, and task lines after it are part of the notes. To change an existing task\'s checklist, change only those first lines, and keep the rest as it is.';

const taskInsertSchemaWithTagIds = taskInsertSchema.extend({
  description: taskInsertSchema.shape.description.describe(NOTES_FORMAT),
  id: taskInsertSchema.shape.id.describe(
    "Leave out. The apps choose it, so that a create they send again returns the task already made."
  ),
  tagIds: tagIdsSchema.optional(),
});

const taskUpdateSchemaWithTagIds = taskUpdateSchema.extend({
  description: taskUpdateSchema.shape.description.describe(NOTES_FORMAT),
  tagIds: tagIdsSchema.optional(),
});

// Only the server records when a task was done, and `tasks.reorderSubtasks`
// places a subtask.
const clientTaskInsertSchema = taskInsertSchemaWithTagIds.omit({
  completedAt: true,
  createdAt: true,
  subtaskPosition: true,
  updatedAt: true,
  userId: true,
});

export type CreateTaskInput = z.output<typeof clientTaskInsertSchema>;

// A task's ID, owner and creation time never change through an update.
const clientTaskUpdateSchema = taskUpdateSchemaWithTagIds
  .omit({
    createdAt: true,
    id: true,
    subtaskPosition: true,
    userId: true,
  })
  .extend({
    completedAt: taskUpdateSchema.shape.completedAt.describe(
      "Leave out, so it follows the status. Undoing a change passes the time the task had before it."
    ),
    updatedAt: taskUpdateSchema.shape.updatedAt.describe(
      "Leave out, so the task counts as updated now. Undoing a change passes the time the task had before it."
    ),
  });

export type TaskChanges = z.output<typeof clientTaskUpdateSchema>;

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
  .output(z.array(taskSelectSchemaWithTags)); // Returns array (single for non-recurring, multiple for recurring)

export const updateTask = oc
  .errors({ BAD_REQUEST: {}, ...taskNotFound })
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
          "When new dates would leave subtasks outside the task's dates, move those subtasks' dates to the nearest day inside instead of refusing the update."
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

/**
 * A deleted task as the client last read it. Not for one of a series, whose
 * others can have changed since.
 */
const restoredTaskSchema = taskSelectSchema
  .omit({
    isException: true,
    recurrence: true,
    seriesMasterId: true,
    userId: true,
  })
  .extend({
    id: z.uuidv7(),
    tags: z.array(z.object({ id: z.uuidv7() })),
  });

export type RestoredTask = z.output<typeof restoredTaskSchema>;

export const restoreTasks = oc
  .errors({ BAD_REQUEST: {} })
  .input(z.object({ tasks: z.array(restoredTaskSchema).max(1000) }))
  .output(z.null());

export const getTask = oc
  .errors(taskNotFound)
  .input(z.object({ id: z.uuidv7() }))
  .output(taskSelectSchemaWithTags);

export const reorderSubtasks = oc
  .input(
    z.object({
      parentTaskId: z.uuidv7(),
      subtaskIds: z
        .array(z.uuidv7())
        .describe("Every subtask of the parent, in the new order."),
    })
  )
  .output(z.null());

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
  restore: restoreTasks,
  update: updateTask,
};

export type TaskListParams = z.infer<typeof listTasksParamsSchema>;
