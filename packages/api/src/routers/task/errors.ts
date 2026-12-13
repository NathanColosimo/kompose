import { Schema } from "effect";

export class TaskNotFoundError extends Schema.TaggedError<TaskNotFoundError>()(
  "TaskNotFoundError",
  {
    taskId: Schema.String,
  }
) {}

/** `message` is shown to the user. */
export class InvalidTaskError extends Schema.TaggedError<InvalidTaskError>()(
  "InvalidTaskError",
  {
    message: Schema.String,
  }
) {}

export class TaskBlockNotFoundError extends Schema.TaggedError<TaskBlockNotFoundError>()(
  "TaskBlockNotFoundError",
  {
    blockId: Schema.String,
  }
) {}
