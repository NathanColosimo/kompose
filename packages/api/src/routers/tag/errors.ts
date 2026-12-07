import { Schema } from "effect";

export class TagConflictError extends Schema.TaggedError<TagConflictError>()(
  "TagConflictError",
  {
    name: Schema.String,
  }
) {
  override get message() {
    return `A tag named "${this.name}" already exists.`;
  }
}

export class TagNotFoundError extends Schema.TaggedError<TagNotFoundError>()(
  "TagNotFoundError",
  {
    tagId: Schema.String,
  }
) {}

/** `message` is shown to the user. */
export class InvalidTagError extends Schema.TaggedError<InvalidTagError>()(
  "InvalidTagError",
  {
    message: Schema.String,
  }
) {}
