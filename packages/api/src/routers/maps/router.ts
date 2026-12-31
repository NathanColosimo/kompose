import { env } from "@kompose/env";
import { Effect, Predicate } from "effect";
import { z } from "zod";
import { authed } from "../..";
import { sendAs } from "../../errors";
import { mapsRateLimit } from "../../ratelimit";
import { GoogleMapsError } from "./errors";
import { MIN_QUERY_LENGTH } from "./search";

const AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";

const PlacesErrorSchema = z.object({
  error: z.object({ message: z.string().optional() }).optional(),
  message: z.string().optional(),
});

const PlacesAutocompleteResponseSchema = PlacesErrorSchema.extend({
  suggestions: z
    .array(
      z.object({
        placePrediction: z
          .object({
            place: z.string().optional(),
            placeId: z.string().optional(),
            structuredFormat: z
              .object({
                mainText: z.object({ text: z.string().optional() }).optional(),
                secondaryText: z
                  .object({ text: z.string().optional() })
                  .optional(),
              })
              .optional(),
            text: z.object({ text: z.string().optional() }).optional(),
          })
          .optional(),
      })
    )
    .optional(),
});

const mapSuggestions = Effect.fnUntraced(function* (
  data: z.infer<typeof PlacesAutocompleteResponseSchema>
) {
  const message = data.error?.message || data.message;
  if (message) {
    return yield* new GoogleMapsError({
      message: data.error?.message ?? message,
    });
  }

  return (data.suggestions ?? []).flatMap((suggestion) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) {
      return [];
    }

    const primary = prediction.structuredFormat?.mainText?.text ?? "";
    const secondary = prediction.structuredFormat?.secondaryText?.text;
    const description =
      prediction.text?.text ?? [primary, secondary].filter(Boolean).join(", ");
    if (!description) {
      return [];
    }

    // Empty IDs should fall back to the resource name, just like missing IDs.
    const placeId =
      prediction.placeId || prediction.place?.split("/").pop() || undefined;

    return [
      { description, placeId, primary: primary || description, secondary },
    ];
  });
});

async function extractPlacesErrorMessage(res: Response): Promise<string> {
  let errorDetails = "";
  try {
    const { error, message } = PlacesErrorSchema.parse(await res.json());
    errorDetails = error?.message ?? message ?? "";
  } catch {
    // Keep the HTTP status when the error body isn't what we expect.
  }
  return `Places API error (${res.status})${errorDetails ? `: ${errorDetails}` : ""}`;
}

function placesError(cause: unknown) {
  return new GoogleMapsError({
    cause,
    message: Predicate.isError(cause) ? cause.message : String(cause),
  });
}

const fetchAutocomplete = Effect.fn("GooglePlaces.autocomplete")(function* (
  query: string
) {
  const res = yield* Effect.tryPromise({
    catch: placesError,
    try: () =>
      fetch(AUTOCOMPLETE_URL, {
        body: JSON.stringify({ input: query }),
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": env.GOOGLE_MAPS_API_KEY,
          "X-Goog-FieldMask": [
            "suggestions.placePrediction.placeId",
            "suggestions.placePrediction.place",
            "suggestions.placePrediction.text.text",
            "suggestions.placePrediction.structuredFormat.mainText.text",
            "suggestions.placePrediction.structuredFormat.secondaryText.text",
          ].join(","),
        },
        method: "POST",
      }),
  });
  yield* Effect.annotateCurrentSpan("http.status_code", res.status);
  if (!res.ok) {
    return yield* new GoogleMapsError({
      message: yield* Effect.promise(() => extractPlacesErrorMessage(res)),
    });
  }

  const json = yield* Effect.tryPromise({
    catch: placesError,
    try: () => res.json(),
  });
  const parsed = PlacesAutocompleteResponseSchema.safeParse(json);
  if (!parsed.success) {
    return yield* new GoogleMapsError({
      cause: parsed.error,
      message: `Places API response parse failed: ${parsed.error.message}`,
    });
  }
  return parsed.data;
});

const os = authed.maps.use(mapsRateLimit);

export const mapsRouter = {
  search: os.search.effect(function* ({ errors, input }) {
    const query = input.query.trim();
    if (query.length < MIN_QUERY_LENGTH) {
      return [];
    }

    return yield* fetchAutocomplete(query).pipe(
      Effect.flatMap(mapSuggestions),
      Effect.catchTag("GoogleMapsError", sendAs(errors.BAD_GATEWAY))
    );
  }),
};
