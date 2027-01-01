import { Effect } from "effect";
import { authed } from "../..";
import { sendAs, sendMessageAs } from "../../errors";
import { publishToUser } from "../../realtime/sync";
import { TagService } from "./client";
import { tagSelectSchemaWithIcon } from "./contract";

const os = authed.tags;

// Doesn't name the app, as a task's does. A tag's save isn't sent again until
// it's answered, so it can land after the app gave up and read the list.
const publishTagsEvent = (userId: string) =>
  publishToUser(userId, { payload: { tags: true }, type: "tasks" });

export const tagRouter = {
  create: os.create.effect(function* ({ input, context, errors }) {
    const tag = yield* TagService.use((service) =>
      service.createTag(context.user.id, input)
    ).pipe(
      Effect.catchTags({
        InvalidTagError: sendMessageAs(errors.BAD_REQUEST),
        TagConflictError: sendMessageAs(errors.CONFLICT),
      })
    );
    yield* publishTagsEvent(context.user.id);
    return tagSelectSchemaWithIcon.parse(tag);
  }),

  delete: os.delete.effect(function* ({ input, context, errors }) {
    yield* TagService.use((service) =>
      service.deleteTag(context.user.id, input.id)
    ).pipe(Effect.catchTag("TagNotFoundError", sendAs(errors.NOT_FOUND)));
    yield* publishTagsEvent(context.user.id);
    return null;
  }),

  list: os.list.effect(function* ({ context }) {
    const tags = yield* TagService.use((service) =>
      service.listTags(context.user.id)
    );
    return tagSelectSchemaWithIcon.array().parse(tags);
  }),

  update: os.update.effect(function* ({ input, context, errors }) {
    const tag = yield* TagService.use((service) =>
      service.updateTag(context.user.id, input.id, {
        color: input.color,
        icon: input.icon,
        name: input.name,
      })
    ).pipe(
      Effect.catchTags({
        InvalidTagError: sendMessageAs(errors.BAD_REQUEST),
        TagConflictError: sendMessageAs(errors.CONFLICT),
        TagNotFoundError: sendAs(errors.NOT_FOUND),
      })
    );
    yield* publishTagsEvent(context.user.id);
    return tagSelectSchemaWithIcon.parse(tag);
  }),
};
