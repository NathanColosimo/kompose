import type { LinkMeta } from "@kompose/db/schema/link";
import { env } from "@kompose/env";
import { Effect, Redacted } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";
import { fetchJson } from "../fetch";
import type { LinkResolver } from "../types";
import { LinkParseError, roundToNearest15Min } from "../types";

// ============================================================================
// Zod schemas for YouTube Data API v3 responses
// ============================================================================

const YOUTUBE_VIDEO_ID_PATTERNS = [
  /^https?:\/\/(?:www\.)?youtube\.com\/watch\?(?:[^#]*&)?v=(?<videoId>[\w-]{11})(?![\w-])/u,
  /^https?:\/\/youtu\.be\/(?<videoId>[\w-]{11})(?![\w-])/u,
  /^https?:\/\/(?:www\.)?youtube\.com\/shorts\/(?<videoId>[\w-]{11})(?![\w-])/u,
];

const youtubeVideoItem = z.object({
  contentDetails: z.object({
    duration: z.string(),
  }),
  snippet: z.object({
    channelTitle: z.string(),
    description: z.string(),
    thumbnails: z.object({
      default: z.object({ url: z.string() }).optional(),
      high: z.object({ url: z.string() }).optional(),
    }),
    title: z.string(),
  }),
});

const youtubeVideosResponse = z.object({
  items: z.array(youtubeVideoItem),
});

const ISO_DURATION_PATTERN =
  /PT(?:(?<hours>\d+)H)?(?:(?<minutes>\d+)M)?(?:(?<seconds>\d+)S)?/u;

/** Parse YouTube's hours/minutes/seconds duration form, e.g. PT1H2M10S. */
function parseIsoDuration(iso: string): number {
  const match = iso.match(ISO_DURATION_PATTERN);
  if (!match) {
    return 0;
  }
  const hours = Number.parseInt(match[1] || "0", 10);
  const minutes = Number.parseInt(match[2] || "0", 10);
  const seconds = Number.parseInt(match[3] || "0", 10);
  return hours * 3600 + minutes * 60 + seconds;
}

/** Fetch metadata for a YouTube video via Data API v3 */
const parseYoutubeLink = Effect.fn("YouTube.parseLink")(function* ({
  url,
  videoId,
}: {
  url: string;
  videoId: string;
}) {
  const apiKey = env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return yield* new LinkParseError({
      message: "YouTube API key not configured",
      url,
    });
  }

  const data = yield* fetchJson(
    {
      label: "YouTube API",
      link: url,
      request: HttpClientRequest.get(
        "https://www.googleapis.com/youtube/v3/videos",
        {
          urlParams: {
            id: videoId,
            // Redacted, so the key stays out of spans and error messages.
            key: Redacted.make(apiKey),
            part: "contentDetails,snippet",
          },
        }
      ),
    },
    youtubeVideosResponse
  );

  const item = data.items[0];
  if (!item) {
    return yield* new LinkParseError({
      message: "YouTube video not found",
      url,
    });
  }

  const result: LinkMeta & { provider: "youtube" } = {
    channelName: item.snippet.channelTitle,
    description: item.snippet.description,
    durationSeconds: roundToNearest15Min(
      parseIsoDuration(item.contentDetails.duration)
    ),
    fetchedAt: new Date().toISOString(),
    provider: "youtube",
    thumbnailUrl:
      item.snippet.thumbnails.high?.url ?? item.snippet.thumbnails.default?.url,
    title: item.snippet.title,
    url,
  };

  return result;
});

export const youtubeResolver: LinkResolver = (parsed, url) => {
  for (const pattern of YOUTUBE_VIDEO_ID_PATTERNS) {
    const videoId = parsed.href.match(pattern)?.groups?.videoId;
    if (videoId) {
      return parseYoutubeLink({ url, videoId });
    }
  }
};
