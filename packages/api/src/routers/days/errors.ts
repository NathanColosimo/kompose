import { Schema } from "effect";
import type { PublicError } from "../../errors";

/** A phone sent data for a plugin the user hasn't connected, or disconnected. */
export class PluginNotConnectedError extends Schema.TaggedError<PluginNotConnectedError>()(
  "PluginNotConnectedError",
  { pluginId: Schema.String }
) {
  get publicError(): PublicError {
    return {
      code: "NOT_FOUND",
      message: `The ${this.pluginId} plugin isn't connected.`,
    };
  }
}
