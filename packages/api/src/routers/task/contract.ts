import { linkMetaSchema } from "@kompose/db/schema/link";
import {
  taskInsertSchema,
  taskSelectSchema,
  taskUpdateSchema,
} from "@kompose/db/schema/task";
import {
  taskBlockInsertSchema,
  taskBlockSelectSchema,
  taskBlockUpdateSchema,
} from "@kompose/db/schema/task-block";
import { instantSchema, plainDateSchema } from "@kompose/db/schema/temporal";
import type { InferSchemaOutput, ProcedureContract } from "@orpc/contract";
import { oc } from "@orpc/contract";
import type { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import z from "zod";
import { tagSelectSchemaWithIcon } from "../tag/contract";

// Re-export types for frontend use (native app lacks @kompose/db dependency)
export type { LinkMeta } from "@kompose/db/schema/link";
export type { TaskRecurrence } from "@kompose/db/schema/task";

export const taskSchema = taskSelectSchema.extend({
  blocks: z
    .array(taskBlockSelectSchema.omit({ taskId: true }))
    .describe(
      "The task's scheduled blocks, earliest first. While it has any, startDate, startTime and durationMinutes copy its earliest open block, or its latest if all are done."
    ),
  tags: z.array(tagSelectSchemaWithIcon),
});

/** The checklist convention of `@kompose/state/checklist`, for agents. */
const NOTES_FORMAT =
  'The task\'s notes. Its checklist is the run of Markdown task lines the notes start with, one per item: "- [ ] Oat milk", or "- [x] Oat milk" once done ("*" and "X" are read too). Other notes follow after a blank line. The first blank or non-item line ends the checklist, and task lines after it are part of the notes. To change an existing task\'s checklist, change only those first lines, and keep the rest as it is.';

/** A block to schedule, as `tasks.split` and `tasks.addBlock` take it. */
const newBlockSchema = taskBlockInsertSchema
  .pick({ durationMinutes: true, startDate: true, startTime: true })
  .extend({
    id: z
      .uuidv7()
      .optional()
      .transform((given) => given ?? uuidv7())
      .describe("Leave out to let the server assign it."),
  });

export const taskContract = {
  list: oc
    .input(
      z
        .object({
          params: z
            .object({
              completedAtMax: instantSchema
                .describe(
                  "Latest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-13T23:59:59.999999-05:00 for through the end of Dec 13. Only done tasks have one."
                )
                .nullish(),
              completedAtMin: instantSchema
                .describe(
                  "Earliest completion time to include (inclusive), as an ISO date-time with the user's UTC offset, e.g. 2026-12-07T00:00:00-05:00 for from the start of Dec 7. Only done tasks have one."
                )
                .nullish(),
              dueDateMax: plainDateSchema
                .describe("Latest due date to include (YYYY-MM-DD).")
                .nullish(),
              dueDateMin: plainDateSchema
                .describe("Earliest due date to include (YYYY-MM-DD).")
                .nullish(),
              parentTaskId: z
                .uuidv7()
                .describe("Only subtasks of this task.")
                .nullish(),
              limit: z
                .int()
                .min(1)
                .max(500)
                .describe(
                  "Maximum number of tasks to return, newest created first."
                )
                .nullish(),
              query: z
                .string()
                .trim()
                .describe(
                  "Case-insensitive text to match in the title or description."
                )
                .nullish(),
              startDateMax: plainDateSchema
                .describe("Latest start date to include (YYYY-MM-DD).")
                .nullish(),
              startDateMin: plainDateSchema
                .describe("Earliest start date to include (YYYY-MM-DD).")
                .nullish(),
              status: z
                .array(taskSelectSchema.shape.status)
                .describe("Only tasks with one of these statuses.")
                .nullish(),
              tagIds: z
                .array(z.uuidv7())
                .describe("Only tasks that have at least one of these tag IDs.")
                .nullish(),
            })
            .optional(),
        })
        .optional()
    )
    .output(z.array(taskSchema)),

  get: oc
    .errors({ NOT_FOUND: { message: "Task not found." } })
    .input(z.object({ id: z.uuidv7() }))
    .output(taskSchema),

  create: oc
    .errors({ BAD_REQUEST: {} })
    .input(
      taskInsertSchema
        // Only the server records when a task was done, and
        // `tasks.reorderSubtasks` places a subtask.
        .omit({
          completedAt: true,
          createdAt: true,
          subtaskPosition: true,
          updatedAt: true,
          userId: true,
        })
        .extend({
          description:
            taskInsertSchema.shape.description.describe(NOTES_FORMAT),
          tagIds: z.array(z.uuidv7()).optional(),
        })
    )
    // One task, or every occurrence of a repeating one.
    .output(z.array(taskSchema)),

  update: oc
    .errors({ BAD_REQUEST: {}, NOT_FOUND: { message: "Task not found." } })
    .input(
      z.object({
        id: z.uuidv7(),
        // For a repeating task: this one, or this and every later one.
        scope: z.enum(["this", "following"]),
        task: taskUpdateSchema
          // A task's ID, owner and creation time never change through an update.
          .omit({
            completedAt: true,
            createdAt: true,
            id: true,
            subtaskPosition: true,
            userId: true,
          })
          .extend({
            description:
              taskUpdateSchema.shape.description.describe(NOTES_FORMAT),
            tagIds: z.array(z.uuidv7()).optional(),
            updatedAt: taskUpdateSchema.shape.updatedAt.describe(
              "Leave out, so the task counts as updated now. Undoing a change passes the time the task had before it."
            ),
          }),
        completeOpenSubtasks: z
          .boolean()
          .describe(
            "When the task ends up done, also mark its unfinished subtasks done. Without it, subtasks keep their status."
          )
          .optional(),
        moveSubtasksInside: z
          .boolean()
          .describe(
            "When new dates would leave subtasks outside the task's dates, move those subtasks' dates, and their open blocks, to the nearest day inside instead of refusing the update."
          )
          .optional(),
      })
    )
    // Every task that changed: "following" changes several.
    .output(z.array(taskSchema)),

  delete: oc
    .input(z.object({ id: z.uuidv7(), scope: z.enum(["this", "following"]) }))
    .output(z.null()),

  reorderSubtasks: oc
    .input(
      z.object({
        parentTaskId: z.uuidv7(),
        subtaskIds: z
          .array(z.uuidv7())
          .describe("Every subtask of the parent, in the new order."),
      })
    )
    .output(z.null()),

  split: oc
    .errors({ BAD_REQUEST: {}, NOT_FOUND: { message: "Task not found." } })
    .input(
      z.object({
        taskId: z.uuidv7(),
        blocks: z.array(newBlockSchema).min(2).max(50),
      })
    )
    .output(taskSchema),

  addBlock: oc
    .errors({ BAD_REQUEST: {}, NOT_FOUND: { message: "Task not found." } })
    .input(
      z.object({
        taskId: z.uuidv7(),
        block: newBlockSchema,
        firstBlockId: z
          .uuidv7()
          .optional()
          .transform((given) => given ?? uuidv7())
          .describe(
            "For a timed task with no blocks: the ID of the block that keeps its original slot. Leave out to let the server assign it."
          ),
      })
    )
    .output(taskSchema),

  updateBlock: oc
    .errors({ BAD_REQUEST: {}, NOT_FOUND: { message: "Task not found." } })
    .input(
      z.object({
        taskId: z.uuidv7(),
        // In lower case, as stored: the service matches a block's ID as
        // text, where Postgres would match either case.
        blockId: z.uuidv7().toLowerCase(),
        block: taskBlockUpdateSchema
          .omit({ id: true, taskId: true })
          .refine((block) => Object.keys(block).length > 0, {
            error: "Give at least one field to change.",
          }),
      })
    )
    .output(taskSchema),

  deleteBlock: oc
    .errors({ BAD_REQUEST: {}, NOT_FOUND: { message: "Task not found." } })
    .input(z.object({ taskId: z.uuidv7(), blockId: z.uuidv7().toLowerCase() }))
    .output(taskSchema),

  parseLink: oc
    .errors({
      UNPROCESSABLE_CONTENT: {
        message: "Couldn't load details for this link.",
      },
    })
    .input(z.object({ url: z.string().url() }))
    .output(linkMetaSchema),
};

/** What a handler receives: the procedure's input once parsed. */
type Input<Name extends keyof typeof taskContract> =
  (typeof taskContract)[Name] extends ProcedureContract<
    infer Schema,
    infer _Output,
    infer _Errors
  >
    ? InferSchemaOutput<Schema>
    : never;

export type Task = z.output<typeof taskSchema>;
export type TaskBlock = Task["blocks"][number];
export type TaskListParams = NonNullable<NonNullable<Input<"list">>["params"]>;
export type CreateTaskInput = Input<"create">;
export type UpdateTaskInput = Input<"update">;
export type TaskChanges = UpdateTaskInput["task"];
export type UpdateScope = UpdateTaskInput["scope"];
export type DeleteScope = Input<"delete">["scope"];
type SplitTaskInput = Input<"split">;
type AddBlockInput = Input<"addBlock">;
type UpdateBlockInput = Input<"updateBlock">;
type DeleteBlockInput = Input<"deleteBlock">;
export type BlockWrite =
  SplitTaskInput | AddBlockInput | UpdateBlockInput | DeleteBlockInput;
/** A block's place on the calendar. */
export type BlockSlot = Pick<
  TaskBlock,
  "durationMinutes" | "startDate" | "startTime"
>;
export type BlockSchema<Input, Output extends BlockWrite> = z.ZodType<
  Output,
  Input
>;

/**
 * What a write of `nextStatus` does to the `completedAt` of a task stored
 * with `status`. Only a status change moves it: done stamps `now`, anything
 * else clears it. The server and the apps' optimistic updates both spread
 * this into the task.
 */
export function completedAtChange(
  status: Task["status"],
  nextStatus: Task["status"] | undefined,
  now: Temporal.Instant
): { completedAt?: Temporal.Instant | null } {
  if (nextStatus === undefined || nextStatus === status) {
    return {};
  }
  return { completedAt: nextStatus === "done" ? now : null };
}
