import type { LinkMeta } from "@kompose/db/schema/link";
import { Effect } from "effect";
import { authed } from "../..";
import { sendAs, sendMessageAs } from "../../errors";
import { publishToUser } from "../../realtime/sync";
import { LinkParserService } from "../../services/link-parser/service";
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

function publishTasksEvent(userId: string) {
  return publishToUser(userId, {
    payload: {},
    type: "tasks",
  });
}

export const taskRouter = {
  snapshot: os.snapshot.effect(function* ({ context }) {
    return yield* TaskService.use((service) =>
      service.snapshot(context.user.id)
    );
  }),
  create: os.create.effect(function* ({ input, context, errors }) {
    const id = yield* TaskService.use((service) =>
      service.createTask(context.user.id, {
        ...input,
        links: dedupeLinks(input.links),
      })
    ).pipe(
      Effect.catchTag("InvalidTaskError", sendMessageAs(errors.BAD_REQUEST))
    );
    yield* publishTasksEvent(context.user.id);
    return [
      yield* TaskService.use((service) =>
        service.getTask(context.user.id, id)
      ).pipe(Effect.orDie),
    ];
  }),

  delete: os.delete.effect(function* ({ input, context, errors }) {
    yield* TaskService.use((service) =>
      service.deleteTask(context.user.id, input.id, input.scope)
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return null;
  }),

  get: os.get.effect(function* ({ input, context, errors }) {
    const task = yield* TaskService.use((service) =>
      service.getTask(context.user.id, input.id)
    ).pipe(Effect.catchTag("TaskNotFoundError", sendAs(errors.NOT_FOUND)));
    return task;
  }),

  list: os.list.effect(function* ({ input, context }) {
    const tasks = yield* TaskService.use((service) =>
      service.listTasks(context.user.id, input?.params ?? {})
    );
    return tasks;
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
    const id = yield* TaskService.use((service) =>
      service.updateTask(context.user.id, input.id, task, input.scope)
    ).pipe(
      Effect.catchTags({
        InvalidTaskError: sendMessageAs(errors.BAD_REQUEST),
        TaskNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTasksEvent(context.user.id);
    return id
      ? [
          yield* TaskService.use((service) =>
            service.getTask(context.user.id, id)
          ).pipe(
            Effect.catchTag("TaskNotFoundError", sendAs(errors.NOT_FOUND))
          ),
        ]
      : [];
  }),
};
