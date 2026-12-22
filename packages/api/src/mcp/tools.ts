import { McpRegistrar, mcp } from "@orpc/mcp";
import type { AnyProcedure } from "@orpc/server";
import { DecoratedProcedure } from "@orpc/server";
import { ZodToJsonSchemaConverter } from "@orpc/zod";
import { tagRouter } from "../routers/tag/router";
import { taskRouter } from "../routers/task/router";

/**
 * MCP tools for the user's agents: the app's own task and tag procedures with
 * tool metadata, so schemas, validation, recurrence handling, realtime sync
 * events, and rate limits are the same as in the apps. /api/mcp signs the
 * agent's user into the context that `requireAuth` checks. See documents/mcp.md.
 */

const SUBTASKS =
  "Set parentTaskId to make the task a subtask of another task, e.g. one step of a project; set it to null to make it a task of its own. A subtask is a full task with its own dates, time and status. Subtasks are one level deep, and repeating tasks can't have subtasks or be one. A subtask's start and due dates must fall within its parent's (an unset end doesn't limit, nor does the start of a parent with blocks). Finishing every subtask doesn't finish the parent. Checklist items, written in the description, are different: use them for small steps and subtasks for steps that need their own dates.";

const readOnly = { openWorldHint: false, readOnlyHint: true };

/** Exposes an app procedure as an MCP tool, keeping its schemas and middleware. */
function tool<T extends AnyProcedure>(
  procedure: T,
  meta: Parameters<typeof mcp.tool>[0]
) {
  return new DecoratedProcedure(procedure["~orpc"]).meta(mcp.tool(meta));
}

const blockTerms =
  "A task can have several scheduled blocks, one per work session, in `blocks`; its own startDate, startTime and durationMinutes then copy its next open block. A block's workedMinutes is what the user says they worked: never assume elapsed time was worked. An unconfirmed block (workedMinutes null) that hasn't ended is planned; one that has ended needs confirming, so ask the user how long they worked before you set it. A subtask's unconfirmed blocks must fall within its parent's dates.";

const blockWrite = {
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const mcpRouter = {
  addTaskBlock: tool(taskRouter.addBlock, {
    annotations: blockWrite,
    description: `Add a scheduled block to a task. ${blockTerms} A timed task with no blocks yet keeps its current slot as its first block. To add time later, when the user worked some and needs more, pass workedMinutes for the block they worked in and the new block, in one call. Repeating tasks can't have blocks. Returns the task.`,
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
      "Create a task. Dates are YYYY-MM-DD; startTime is HH:mm:ss in the user's local time and needs a startDate (without one the task is all-day). durationMinutes defaults to 30. tagIds come from list_tags. A recurrence rule creates the whole series; every created occurrence is returned. " +
      SUBTASKS,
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
      'Delete a task permanently. Deleting a task also deletes its subtasks. Use scope "this" for a single task or occurrence; for a task with a seriesMasterId, "following" deletes it and every later occurrence.',
    name: "delete_task",
    title: "Delete task",
  }),
  deleteTaskBlock: tool(taskRouter.deleteBlock, {
    annotations: { ...blockWrite, destructiveHint: true },
    description: `Delete one block of a task, with any worked time it recorded. ${blockTerms} A task left with no blocks stays where its last block was. Returns the task.`,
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
  reorderSubtasks: tool(taskRouter.reorderSubtasks, {
    annotations: {
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      "Reorder a task's subtasks: give every subtask's ID in the new order. Subtasks sort by subtaskPosition, lowest first, then by createdAt.",
    name: "reorder_subtasks",
    title: "Reorder subtasks",
  }),
  searchTasks: tool(taskRouter.list, {
    annotations: readOnly,
    description:
      "Search the user's tasks, newest created first. All params are optional and combine with AND. Always set params.limit (50 is a good default) so the result stays small, and narrow the filters if you get that many back. For what the user got done in a period, pass completedAtMin at the start of its first day and completedAtMax at the end of its last (23:59:59.999999), in the user's local time with their UTC offset. params.parentTaskId lists one task's subtasks; every task has parentTaskId (null unless it is a subtask).",
    name: "search_tasks",
    title: "Search tasks",
  }),
  splitTask: tool(taskRouter.split, {
    annotations: blockWrite,
    description: `Schedule a task that has no blocks yet as two or more blocks, replacing its current slot, for example a 4-hour task as two 2-hour sessions. ${blockTerms} Repeating tasks can't have blocks. Returns the task.`,
    name: "split_task",
    title: "Split task into blocks",
  }),
  updateTask: tool(taskRouter.update, {
    annotations: {
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      'Update a task. Only the fields given in "task" change; pass null to clear one. A task with blocks is scheduled by them, so its startDate, startTime, durationMinutes and recurrence are refused here; move a block with update_task_block. tagIds replaces all tags. Mark a task complete with status "done"; its completedAt is recorded for you. Use scope "this" for a single task or occurrence; for a task with a seriesMasterId, "following" changes it and every later occurrence, except status, which only ever changes on the given task. Returns every task that changed, including subtasks it moved or completed. ' +
      SUBTASKS +
      " New dates that would leave a task's subtasks outside are refused, naming them; ask the user, then retry with moveSubtasksInside: true to move them, and their unconfirmed blocks, inside. Marking a task done leaves its subtasks as they are unless completeOpenSubtasks is true.",
    name: "update_task",
    title: "Update task",
  }),
  updateTaskBlock: tool(taskRouter.updateBlock, {
    annotations: { ...blockWrite, idempotentHint: true },
    description: `Move or resize one block of a task, or set, correct or clear (null) the minutes the user worked in it. ${blockTerms} Returns the task.`,
    name: "update_task_block",
    title: "Update task block",
  }),
};

// The default converter can't describe a Temporal field, and leaves a tool
// that has one with no schema at all.
export const mcpRegistrar = new McpRegistrar(mcpRouter, {
  converters: [new ZodToJsonSchemaConverter()],
});
