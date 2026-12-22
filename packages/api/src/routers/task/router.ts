import type { LinkMeta } from "@kompose/db/schema/link";
import { Effect } from "effect";
import { authed } from "../..";
import { sendAs, sendMessageAs } from "../../errors";
import { publishToUser } from "../../realtime/sync";
import { LinkParserService } from "../../services/link-parser/service";
import { tagSelectSchemaWithIcon } from "../tag/contract";
import { TaskService } from "./client";

/** Deduplicate links by URL — later entries win when URLs collide */
function dedupeLinks(links: LinkMeta[] | undefined): LinkMeta[] | undefined {
  if (!links || links.length <= 1) {
    return links;
  }
  const map = new Map<string, LinkMeta>();
  for (const link of links) {
    map.set(link.url, link);
  }
  return [...map.values()];
}

const os = authed.tasks;

const normalizeTaskTags = <T extends { tags: Array<{ icon: string }> }>(
  task: T
) => ({
  ...task,
  tags: task.tags.map((tag) => tagSelectSchemaWithIcon.parse(tag)),
});

function publishTasksEvent(userId: string) {
  return publishToUser(userId, {
    payload: {},
    type: "tasks",
  });
}

export const taskRouter = {
  addBlock: os.addBlock.effect(function* ({ input, context, errors }) {
    const task = yield* TaskService.use((service) =>
      service.addTaskBlock(
        context.user.id,
        input.taskId,
        input.block,
        input.workedMinutes
      )
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return normalizeTaskTags(task);
  }),

  create: os.create.effect(function* ({ input, context, errors }) {
    const tasks = yield* TaskService.use((service) =>
      service.createTask(context.user.id, {
        ...input,
        links: dedupeLinks(input.links),
        userId: context.user.id,
      })
    ).pipe(
      Effect.catchTag("InvalidTaskError", sendMessageAs(errors.BAD_REQUEST))
    );
    yield* publishTasksEvent(context.user.id);
    return tasks.map(normalizeTaskTags);
  }),

  delete: os.delete.effect(function* ({ input, context }) {
    yield* TaskService.use((service) =>
      service.deleteTask(context.user.id, input.id, input.scope)
    );
    yield* publishTasksEvent(context.user.id);
    return null;
  }),

  deleteBlock: os.deleteBlock.effect(function* ({ input, context, errors }) {
    const task = yield* TaskService.use((service) =>
      service.deleteTaskBlock(context.user.id, input.taskId, input.blockId)
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return normalizeTaskTags(task);
  }),

  get: os.get.effect(function* ({ input, context, errors }) {
    const task = yield* TaskService.use((service) =>
      service.getTask(context.user.id, input.id)
    ).pipe(Effect.catchTag("TaskNotFoundError", sendAs(errors.NOT_FOUND)));
    return normalizeTaskTags(task);
  }),

  list: os.list.effect(function* ({ input, context }) {
    const tasks = yield* TaskService.use((service) =>
      service.listTasks(context.user.id, input?.params ?? {})
    );
    return tasks.map(normalizeTaskTags);
  }),

  parseLink: os.parseLink.effect(function* ({ input, errors }) {
    return yield* LinkParserService.use((service) =>
      service.parseLink(input.url)
    ).pipe(
      Effect.catchTag("LinkParseError", sendAs(errors.UNPROCESSABLE_CONTENT))
    );
  }),

  reorderSubtasks: os.reorderSubtasks.effect(function* ({ input, context }) {
    yield* TaskService.use((service) =>
      service.reorderSubtasks(
        context.user.id,
        input.parentTaskId,
        input.subtaskIds
      )
    );
    yield* publishTasksEvent(context.user.id);
    return null;
  }),

  split: os.split.effect(function* ({ input, context, errors }) {
    const task = yield* TaskService.use((service) =>
      service.splitTask(context.user.id, input.taskId, input.blocks)
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return normalizeTaskTags(task);
  }),

  update: os.update.effect(function* ({ input, context, errors }) {
    const task = input.task.links
      ? { ...input.task, links: dedupeLinks(input.task.links) }
      : input.task;
    const tasks = yield* TaskService.use((service) =>
      service.updateTask(context.user.id, input.id, task, input.scope, {
        completeOpenSubtasks: input.completeOpenSubtasks,
        moveSubtasksInside: input.moveSubtasksInside,
      })
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return tasks.map(normalizeTaskTags);
  }),

  updateBlock: os.updateBlock.effect(function* ({ input, context, errors }) {
    const task = yield* TaskService.use((service) =>
      service.updateTaskBlock(context.user.id, input)
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return normalizeTaskTags(task);
  }),
};
