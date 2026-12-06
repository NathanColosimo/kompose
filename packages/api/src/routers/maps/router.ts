import { env } from "@kompose/env";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { implement } from "@orpc/server";
import { z } from "zod";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { globalRateLimit, mapsRateLimit } from "../../ratelimit";
import type { LocationSuggestion } from "./contract";
import { mapsContract } from "./contract";
import { GoogleMapsError } from "./errors";

const tracer = trace.getTracer("kompose-api");

const AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";
const MIN_QUERY_LENGTH = 2;

const PlacesAutocompleteResponseSchema = z.object({
  error: z.object({ message: z.string().optional() }).optional(),
  message: z.string().optional(),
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

function mapSuggestions(
  data: z.infer<typeof PlacesAutocompleteResponseSchema>
): LocationSuggestion[] {
  if (data.error?.message || data.message) {
    throw new GoogleMapsError({
      message: data.error?.message ?? data.message ?? "Places API error",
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
}

async function extractPlacesErrorMessage(res: Response): Promise<string> {
  let errorDetails = "";
  try {
    const errorBody = (await res.json()) as {
      error?: { message?: string };
      message?: string;
    };
    errorDetails = errorBody.error?.message ?? errorBody.message ?? "";
  } catch {
    // Keep the HTTP status when the error body isn't JSON.
  }
  return `Places API error (${res.status})${errorDetails ? `: ${errorDetails}` : ""}`;
}

function fetchAutocomplete(query: string) {
  return tracer.startActiveSpan("GooglePlaces.autocomplete", async (span) => {
    span.setAttribute("query", query);
    try {
      const res = await fetch(AUTOCOMPLETE_URL, {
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
      });

      span.setAttribute("http.status_code", res.status);

      if (!res.ok) {
        throw new GoogleMapsError({
          message: await extractPlacesErrorMessage(res),
        });
      }

      const json = await res.json();
      const parsed = PlacesAutocompleteResponseSchema.safeParse(json);
      if (!parsed.success) {
        throw new GoogleMapsError({
          message: `Places API response parse failed: ${parsed.error.message}`,
        });
      }
      return parsed.data;
    } catch (error) {
      span.recordException(
        error instanceof Error ? error : new Error(String(error))
      );
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

const os = implement(mapsContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit)
  .use(mapsRateLimit);

export const mapsRouter = os.router({
  search: os.search.handler(async ({ errors, input }) => {
    const query = input.query.trim();
    if (query.length < MIN_QUERY_LENGTH) {
      return [];
    }

    try {
      return mapSuggestions(await fetchAutocomplete(query));
    } catch (cause) {
      throw cause instanceof GoogleMapsError
        ? errors.BAD_GATEWAY({ cause })
        : cause;
    }
  }),
});
