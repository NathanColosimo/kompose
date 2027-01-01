import { pluginProviderSchema } from "@kompose/plugins";
import { Schema } from "effect";

export function formatUnknownCause(cause: unknown): string {
  if (cause instanceof Error) {
    return cause.message?.trim() || cause.name || "Unknown error";
  }
  if (typeof cause === "string") {
    return cause || "Unknown error";
  }
  if (
    typeof cause === "object" &&
    cause &&
    "message" in cause &&
    typeof cause.message === "string"
  ) {
    return cause.message.trim() || "Unknown error";
  }
  return "Unknown error";
}

export class WebhookRepositoryError extends Schema.TaggedError<WebhookRepositoryError>()(
  "WebhookRepositoryError",
  {
    message: Schema.String,
    operation: Schema.String,
  }
) {}

export class WebhookProviderError extends Schema.TaggedError<WebhookProviderError>()(
  "WebhookProviderError",
  {
    message: Schema.String,
    operation: Schema.String,
    provider: Schema.Literals(pluginProviderSchema.options),
  }
) {}

export class WebhookAuthError extends Schema.TaggedError<WebhookAuthError>()(
  "WebhookAuthError",
  {
    accountId: Schema.String,
    message: Schema.String,
  }
) {}

export class WebhookValidationError extends Schema.TaggedError<WebhookValidationError>()(
  "WebhookValidationError",
  {
    message: Schema.String,
  }
) {}
