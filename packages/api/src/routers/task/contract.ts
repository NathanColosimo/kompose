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

const id = z.uuidv7();
const tagIds = z.array(id).optional();
/** For a repeating task: this one, or this and every later one. */
const scope = z.enum(["this", "following"]);
/** The checklist convention of `@kompose/state/checklist`, for agents. */
const description = taskUpdateSchema.shape.description.describe(
  'The task\'s notes. Its checklist is the run of Markdown task lines the notes start with, one per item: "- [ ] Oat milk", or "- [x] Oat milk" once done ("*" and "X" are read too). Other notes follow after a blank line. The first blank or non-item line ends the checklist, and task lines after it are part of the notes. To change an existing task\'s checklist, change only those first lines, and keep the rest as it is.'
);

/**
 * In lower case, as stored: the service finds a block among its task's by
 * comparing strings, where Postgres would match either case.
 */
const blockId = id.toLowerCase();
const newBlockId = blockId.optional().transform((given) => given ?? uuidv7());
const newBlock = taskBlockInsertSchema
  .pick({ durationMinutes: true, startDate: true, startTime: true })
  .extend({
    id: newBlockId.describe(
      "Leave out to let the server assign the new block's ID."
    ),
  });

/**
 * The inputs of the four block writes. The apps parse a write with these
 * before saving it, to refuse it in the server's words and to name its new
 * blocks, so the next edit can target one that hasn't been saved yet.
 */
export const blockWrites = {
  split: z.object({
    taskId: id,
    blocks: z.array(newBlock).min(2).max(50),
  }),
  addBlock: z.object({
    taskId: id,
    block: newBlock,
    firstBlockId: newBlockId.describe(
      "Leave out to let the server assign the original slot's ID."
    ),
  }),
  updateBlock: z.object({
    taskId: id,
    blockId,
    block: taskBlockUpdateSchema
      .pick({
        done: true,
        durationMinutes: true,
        startDate: true,
        startTime: true,
      })
      .refine((block) => Object.keys(block).length > 0, {
        error: "Give at least one field to change.",
      }),
  }),
  deleteBlock: z.object({ taskId: id, blockId }),
};

const notFound = { NOT_FOUND: { message: "Task not found." } };
const blockWrite = oc
  .errors({ BAD_REQUEST: {}, ...notFound })
  .output(taskSchema);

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
              parentTaskId: id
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
                .array(id)
                .describe("Only tasks that have at least one of these tag IDs.")
                .nullish(),
            })
            .optional(),
        })
        .optional()
    )
    .output(z.array(taskSchema)),

  get: oc.errors(notFound).input(z.object({ id })).output(taskSchema),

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
        .extend({ description, tagIds })
    )
    // One task, or every occurrence of a repeating one.
    .output(z.array(taskSchema)),

  update: oc
    .errors({ BAD_REQUEST: {}, ...notFound })
    .input(
      z.object({
        id,
        scope,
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
            description,
            tagIds,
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

  delete: oc.input(z.object({ id, scope })).output(z.null()),

  reorderSubtasks: oc
    .input(
      z.object({
        parentTaskId: id,
        subtaskIds: z
          .array(id)
          .describe("Every subtask of the parent, in the new order."),
      })
    )
    .output(z.null()),

  split: blockWrite.input(blockWrites.split),
  addBlock: blockWrite.input(blockWrites.addBlock),
  updateBlock: blockWrite.input(blockWrites.updateBlock),
  deleteBlock: blockWrite.input(blockWrites.deleteBlock),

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
export type BlockWrite = z.output<
  (typeof blockWrites)[keyof typeof blockWrites]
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

/**
 * The block a task's own startDate, startTime and durationMinutes copy: its
 * earliest open block, or its latest once every block is done.
 * `blocks` are earliest first, as the API lists them.
 */
export function mirroredBlock(blocks: readonly TaskBlock[]) {
  return blocks.find((block) => !block.done) ?? blocks.at(-1);
}
