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
  "Set parentTaskId to make the task a subtask of another task, e.g. one step of a project; set it to null to make it a task of its own. A subtask is a full task with its own dates, time and status. Subtasks are one level deep, and repeating tasks can't have subtasks or be one. A subtask's start and due dates must fall within its parent's (an unset end doesn't limit, nor does the start of a parent with blocks). Finishing every subtask doesn't finish the parent. The items of its checklist are different: use them for small steps and subtasks for steps that need their own dates.";

const BLOCKS =
  "A task can have several scheduled blocks, one per work session, in `blocks`; its startDate, startTime and durationMinutes then copy its earliest open block, or its latest once all are done. A subtask's open blocks must fall within its parent's dates. A block's startDate is YYYY-MM-DD and its startTime HH:mm:ss, in the user's local time; it is at most 24 hours long.";

const readOnly = { openWorldHint: false, readOnlyHint: true };

/** Exposes an app procedure as an MCP tool, keeping its schemas and middleware. */
function tool<T extends AnyProcedure>(
  procedure: T,
  meta: Parameters<typeof mcp.tool>[0]
) {
  return new DecoratedProcedure(procedure["~orpc"]).meta(mcp.tool(meta));
}

const mcpRouter = {
  addTaskBlock: tool(taskRouter.addBlock, {
    annotations: {
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description: `Add a scheduled block to a task. ${BLOCKS} A timed task with no blocks keeps its original slot as an open block alongside the new one. Repeating tasks can't have blocks. Returns the task.`,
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
      "Create a task. Dates are YYYY-MM-DD; startTime is HH:mm:ss in the user's local time and needs a startDate (without one the task is all-day). durationMinutes defaults to 30. tagIds come from list_tags. A task with a recurrence repeats from its startDate, which it needs; its first occurrence is returned. " +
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
    annotations: {
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    description: `Delete one block of a task. ${BLOCKS} A task left with no blocks stays where its last block was. Returns the task.`,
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
  searchTasks: tool(taskRouter.search, {
    annotations: readOnly,
    description:
      "Search the user's tasks, newest created first. All params are optional and combine with AND. Always set params.limit (50 is a good default) so the result stays small, and narrow the filters if you get that many back. For what the user got done in a period, pass completedAtMin at the start of its first day and completedAtMax at the end of its last (23:59:59.999999), in the user's local time with their UTC offset. Of a repeating task it finds the days around today, the next one, and those changed on their own; a date param finds every day in its period. params.parentTaskId lists one task's subtasks; every task has parentTaskId (null unless it is a subtask).",
    name: "search_tasks",
    title: "Search tasks",
  }),
  splitTask: tool(taskRouter.split, {
    annotations: {
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    description: `Schedule a task that has no blocks yet as two or more blocks, replacing its current slot, for example a 4-hour task as two 2-hour sessions. ${BLOCKS} Repeating tasks can't have blocks. Returns the task.`,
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
      'Update a task. Only the fields given in "task" change; pass null to clear one. A task with blocks is scheduled by them, so its startDate, startTime, durationMinutes and recurrence are refused here; move a block with update_task_block. tagIds replaces all tags. Mark a task complete with status "done"; its completedAt is recorded for you. Use scope "this" for a single task or occurrence; for a task with a seriesMasterId, "following" changes it and every later occurrence, except status, which only ever changes on the given task; new checklist items reach the later ones unticked, but a checklist with the items the task already has leaves theirs alone: to give them that list, send it unticked to the next occurrence with "following". Returns the task, then the subtasks it moved or completed. ' +
      SUBTASKS +
      " New dates that would leave a task's subtasks outside are refused, naming them; ask the user, then retry with moveSubtasksInside: true to move them, and their open blocks, inside. Marking a task done leaves its subtasks as they are unless completeOpenSubtasks is true.",
    name: "update_task",
    title: "Update task",
  }),
  updateTaskBlock: tool(taskRouter.updateBlock, {
    annotations: {
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description: `Move or resize a task block, or set block.done: true once the user worked it, false to reopen it. A done block counts its full duration as worked. Never infer work from elapsed time: ask the user before marking a block done. ${BLOCKS} Returns the task.`,
    name: "update_task_block",
    title: "Update task block",
  }),
};

// The default converter can't describe a Temporal field, and leaves a tool
// that has one with no schema at all.
export const mcpRegistrar = new McpRegistrar(mcpRouter, {
  converters: [new ZodToJsonSchemaConverter()],
});
