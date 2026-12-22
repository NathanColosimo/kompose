import { Effect } from "effect";
import { authed } from "../..";
import { sendAs, sendMessageAs } from "../../errors";
import { publishToUser } from "../../realtime/sync";
import { TagService } from "./client";
import type { TagSelect } from "./contract";
import { tagSelectSchemaWithIcon } from "./contract";

const os = authed.tags;

function publishTagsEvent(userId: string) {
  return publishToUser(userId, { payload: {}, type: "tags" });
}

export const tagRouter = {
  create: os.create.effect(function* ({ input, context, errors }) {
    const tag = yield* TagService.use((service) =>
      service.createTag(context.user.id, {
        ...input,
        userId: context.user.id,
      })
    ).pipe(
      Effect.catchTags({
        InvalidTagError: sendMessageAs(errors.BAD_REQUEST),
        TagConflictError: sendMessageAs(errors.CONFLICT),
      })
    );
    yield* publishTagsEvent(context.user.id);
    const parsedTag: TagSelect = tagSelectSchemaWithIcon.parse(tag);
    return parsedTag;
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
    const parsedTags: TagSelect[] = tagSelectSchemaWithIcon.array().parse(tags);
    return parsedTags;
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
    const parsedTag: TagSelect = tagSelectSchemaWithIcon.parse(tag);
    return parsedTag;
  }),
};
