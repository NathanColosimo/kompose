import { mcp } from "@orpc/mcp";
import type { AnyProcedure } from "@orpc/server";
import { DecoratedProcedure } from "@orpc/server";
import { tagRouter } from "../routers/tag/router";
import { taskRouter } from "../routers/task/router";

/**
 * MCP tools for the user's agents: the app's own task and tag procedures with
 * tool metadata, so schemas, validation, recurrence handling, realtime sync
 * events, and rate limits are the same as in the apps. /api/mcp signs the
 * agent's user into the context that `requireAuth` checks. See documents/mcp.md.
 */

const readOnly = { openWorldHint: false, readOnlyHint: true };

/** Exposes an app procedure as an MCP tool, keeping its schemas and middleware. */
function tool<T extends AnyProcedure>(
  procedure: T,
  meta: Parameters<typeof mcp.tool>[0]
) {
  return new DecoratedProcedure(procedure["~orpc"]).meta(mcp.tool(meta));
}

const blockTerms =
  "A task split into blocks has one scheduled block per work session in `blocks`; its own startDate, startTime and durationMinutes then show its next open block. A block's workedMinutes is what the user says they worked: never assume elapsed time was worked. An unconfirmed block (workedMinutes null) that hasn't ended is planned; one that has ended needs confirming, so ask the user how long they worked before you set it.";

export const mcpRouter = {
  addTaskBlock: tool(taskRouter.addBlock, {
    annotations: {
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description: `Add a scheduled block to a task. ${blockTerms} A task not split yet keeps its current timed slot as its first block. To add time later, when the user worked some and needs more: pass confirmBlock with the block they worked in (the open block's id, or null while the task has no blocks) and the minutes worked (0 if they didn't work), and the new block, in one call. Returns the task.`,
    name: "add_task_block",
    title: "Add task block",
  }),
  createTask: tool(taskRouter.create, {
    annotations: {
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description:
      "Create a task. Dates are YYYY-MM-DD; startTime is HH:mm:ss in the user's local time and needs a startDate (without one the task is all-day). durationMinutes defaults to 30. tagIds come from list_tags. A recurrence rule creates the whole series; every created occurrence is returned.",
    name: "create_task",
    title: "Create task",
  }),
  deleteTask: tool(taskRouter.delete, {
    annotations: {
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      'Delete a task permanently. Use scope "this" for a single task or occurrence; for a task with a seriesMasterId, "following" deletes it and every later occurrence.',
    name: "delete_task",
    title: "Delete task",
  }),
  deleteTaskBlock: tool(taskRouter.deleteBlock, {
    annotations: {
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    description: `Delete one block of a split task, with any worked time it recorded. ${blockTerms} When one unconfirmed block is left, the task becomes an ordinary task at that block's time; deleting the last block leaves it unscheduled. Returns the task.`,
    name: "delete_task_block",
    title: "Delete task block",
  }),
  getTask: tool(taskRouter.get, {
    annotations: readOnly,
    description: "Get one task by ID.",
    name: "get_task",
    title: "Get task",
  }),
  listTags: tool(tagRouter.list, {
    annotations: readOnly,
    description:
      "List the user's tags. Use their IDs to filter search_tasks or set tagIds on a task.",
    name: "list_tags",
    title: "List tags",
  }),
  searchTasks: tool(taskRouter.list, {
    annotations: readOnly,
    description:
      "Search the user's tasks, newest created first. All params are optional and combine with AND. Always set params.limit (50 is a good default) so the result stays small, and narrow the filters if you get that many back. For what the user got done in a period, pass completedAtMin at the start of its first day and completedAtMax at the end of its last (23:59:59.999999), in the user's local time with their UTC offset.",
    name: "search_tasks",
    title: "Search tasks",
  }),
  splitTask: tool(taskRouter.split, {
    annotations: {
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description: `Split a task that isn't split yet into two or more scheduled blocks, replacing its current slot, for example a 4-hour task as two 2-hour sessions. ${blockTerms} Repeating tasks can't be split. Returns the task.`,
    name: "split_task",
    title: "Split task into blocks",
  }),
  updateTask: tool(taskRouter.update, {
    annotations: {
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description:
      'Update a task. Only the fields given in "task" change; pass null to clear one. On a task split into blocks, a new startDate, startTime or durationMinutes moves its open block; use the block tools for the others. tagIds replaces all tags. Mark a task complete with status "done"; its completedAt is recorded for you. Use scope "this" for a single task or occurrence; for a task with a seriesMasterId, "following" changes it and every later occurrence, except status, which only ever changes on the given task. Returns every task that changed.',
    name: "update_task",
    title: "Update task",
  }),
  updateTaskBlock: tool(taskRouter.updateBlock, {
    annotations: {
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description: `Move or resize one block of a split task, or set, correct or clear (null) the minutes the user worked in it. ${blockTerms} Returns the task.`,
    name: "update_task_block",
    title: "Update task block",
  }),
};
