import { Schema } from "effect";

/** A Google Places request failed. `message` is for traces, not users. */
export class GoogleMapsError extends Schema.TaggedError<GoogleMapsError>()(
  "GoogleMapsError",
  {
    cause: Schema.optional(Schema.Unknown),
    message: Schema.String,
  }
) {}
