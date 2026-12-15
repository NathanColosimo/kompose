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

const SUBTASKS =
  "Set parentTaskId to make the task a subtask of another task, e.g. one step of a project; set it to null to make it a task of its own. A subtask is a full task with its own dates, time and status. Subtasks are one level deep: a subtask can't have subtasks, a task with subtasks can't become one, and repeating tasks can't have subtasks or be one. A subtask's start and due dates must fall within its parent's start and due dates (an unset end doesn't limit), and a timed subtask must end by the end of the parent's due day. Finishing every subtask doesn't finish the parent. A task's subtasks are ordered by subtaskPosition, lowest first; a new subtask goes last, and reorder_subtasks changes the order. Checklist items, written in the description, are different: they have no dates of their own; use them for small steps and subtasks for steps that need their own dates.";

const readOnly = { openWorldHint: false, readOnlyHint: true };

/** Exposes an app procedure as an MCP tool, keeping its schemas and middleware. */
function tool<T extends AnyProcedure>(
  procedure: T,
  meta: Parameters<typeof mcp.tool>[0]
) {
  return new DecoratedProcedure(procedure["~orpc"]).meta(mcp.tool(meta));
}

export const mcpRouter = {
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
      "Reorder a task's subtasks. Give subtaskIds in the new order; subtasks left out keep their order after them. Returns every subtask of the task, in the new order.",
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
  updateTask: tool(taskRouter.update, {
    annotations: {
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    description:
      'Update a task. Only the fields given in "task" change; pass null to clear one. tagIds replaces all tags. Mark a task complete with status "done"; its completedAt is recorded for you. Use scope "this" for a single task or occurrence; for a task with a seriesMasterId, "following" changes it and every later occurrence, except status, which only ever changes on the given task. Returns every task that changed, including subtasks it moved or completed. ' +
      SUBTASKS +
      " New dates that would leave a task's subtasks outside are refused with SUBTASKS_OUTSIDE_PARENT, listing them; ask the user, saying that a timed subtask too long for the new days gets shorter, then retry with moveSubtasksInside: true to move them inside. Marking a task done leaves its subtasks as they are unless completeOpenSubtasks is true.",
    name: "update_task",
    title: "Update task",
  }),
};
