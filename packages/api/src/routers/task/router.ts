import type { LinkMeta } from "@kompose/db/schema/link";
import { implement } from "@orpc/server";
import { Effect } from "effect";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { sendAs, sendMessageAs } from "../../errors";
import { globalRateLimit } from "../../ratelimit";
import { publishToUser } from "../../realtime/sync";
import { LinkParserService } from "../../services/link-parser/service";
import { tagSelectSchemaWithIcon } from "../tag/contract";
import { TaskService } from "./client";
import { taskContract } from "./contract";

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

const os = implement(taskContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit);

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

export const taskRouter = os.router({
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

  update: os.update.effect(function* ({ input, context, errors }) {
    const task = input.task.links
      ? { ...input.task, links: dedupeLinks(input.task.links) }
      : input.task;
    const tasks = yield* TaskService.use((service) =>
      service.updateTask(context.user.id, input.id, task, input.scope)
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return tasks.map(normalizeTaskTags);
  }),
});
