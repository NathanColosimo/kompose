import { spotifyResourceType } from "@kompose/db/schema/link";
import { env } from "@kompose/env";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";
import { fetchJson } from "../fetch";
import type { LinkResolver } from "../types";
import { LinkParseError, roundToNearest15Min } from "../types";

// ============================================================================
// Zod schemas for Spotify API responses
// ============================================================================

const SPOTIFY_URL =
  /^https?:\/\/open\.spotify\.com\/(?<resourceType>[a-z]+)\/(?<id>[a-zA-Z0-9]+)/u;

const spotifyResource = z.object({
  id: z.string(),
  resourceType: spotifyResourceType,
});

const spotifyTokenResponse = z.object({
  access_token: z.string(),
});

/**
 * Pictures a link loads without. If any is bad, all are dropped: a bad address
 * would fail `linkMetaSchema`, and the whole link with a 500.
 */
const optionalPictures = z
  .array(z.object({ url: z.url() }))
  .optional()
  .catch(undefined);

const spotifyResourceResponse = z.object({
  /** Has a track's pictures. */
  album: z.object({ images: optionalPictures }).optional().catch(undefined),
  artists: z.array(z.object({ name: z.string() })).optional(),
  description: z.string().optional(),
  duration_ms: z.number(),
  images: z.array(z.object({ url: z.string() })).optional(),
  name: z.string(),
  publisher: z.string().optional(),
  show: z.object({ name: z.string() }).optional(),
});

/** A show has no length, only its episodes do. Clients read 0 as none. */
const spotifyShowResponse = spotifyResourceResponse.extend({
  duration_ms: z.number().default(0),
  images: optionalPictures,
});

const spotifyAlbumResponse = z.object({
  artists: z.array(z.object({ name: z.string() })).optional(),
  images: z.array(z.object({ url: z.string() })).optional(),
  name: z.string(),
  tracks: z.object({
    items: z.array(z.object({ duration_ms: z.number() })),
  }),
});

// ============================================================================

/**
 * Get a Spotify access token via client credentials flow.
 * No user auth needed — app-level read access is sufficient.
 */
const getSpotifyAccessToken = Effect.fn("Spotify.getAccessToken")(function* () {
  const clientId = env.SPOTIFY_CLIENT_ID;
  const clientSecret = env.SPOTIFY_CLIENT_SECRET;

  if (!(clientId && clientSecret)) {
    return yield* new LinkParseError({
      message: "Spotify API credentials not configured",
      url: "",
    });
  }

  const token = yield* fetchJson(
    {
      label: "Spotify token",
      link: "",
      request: HttpClientRequest.post(
        "https://accounts.spotify.com/api/token"
      ).pipe(
        HttpClientRequest.basicAuth(clientId, clientSecret),
        HttpClientRequest.bodyUrlParams({ grant_type: "client_credentials" })
      ),
    },
    spotifyTokenResponse
  );
  return token.access_token;
});

const parseSpotifyLink = Effect.fn("Spotify.parseLink")(function* (
  url: string,
  { id, resourceType }: z.infer<typeof spotifyResource>
) {
  const accessToken = yield* getSpotifyAccessToken();
  const request = {
    link: url,
    request: HttpClientRequest.get(
      `https://api.spotify.com/v1/${resourceType}s/${id}`
    ).pipe(HttpClientRequest.bearerToken(accessToken)),
  };

  if (resourceType === "album") {
    const album = yield* fetchJson(
      { ...request, label: "Spotify album" },
      spotifyAlbumResponse
    );
    const totalMs = album.tracks.items.reduce(
      (sum, t) => sum + t.duration_ms,
      0
    );

    return {
      artistName: album.artists?.[0]?.name,
      description: undefined,
      durationSeconds: roundToNearest15Min(Math.round(totalMs / 1000)),
      fetchedAt: new Date().toISOString(),
      provider: "spotify" as const,
      resourceType,
      thumbnailUrl: album.images?.[0]?.url,
      title: album.name,
      url,
    };
  }

  const resource = yield* fetchJson(
    { ...request, label: "Spotify resource" },
    resourceType === "show" ? spotifyShowResponse : spotifyResourceResponse
  );
  const artistName =
    resource.artists?.[0]?.name ?? resource.show?.name ?? resource.publisher;

  return {
    artistName,
    description: resource.description,
    durationSeconds: roundToNearest15Min(
      Math.round(resource.duration_ms / 1000)
    ),
    fetchedAt: new Date().toISOString(),
    provider: "spotify" as const,
    resourceType,
    thumbnailUrl: (resource.images ?? resource.album?.images)?.[0]?.url,
    title: resource.name,
    url,
  };
});

export const spotifyResolver: LinkResolver = (parsed, url) => {
  const groups = parsed.href.match(SPOTIFY_URL)?.groups;
  if (!groups) {
    return;
  }
  const resource = spotifyResource.safeParse(groups);
  if (resource.success) {
    return parseSpotifyLink(url, resource.data);
  }
};
