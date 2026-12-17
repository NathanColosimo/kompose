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

/** A parent's new dates would leave these subtasks outside them. */
export class SubtasksOutsideParentError extends Schema.TaggedError<SubtasksOutsideParentError>()(
  "SubtasksOutsideParentError",
  {
    subtasks: Schema.Array(
      Schema.Struct({ id: Schema.String, title: Schema.String })
    ),
  }
) {}
