import { z } from "zod";

export const spotifyResourceType = z.enum([
  "track",
  "episode",
  "show",
  "album",
]);

const description = z.string().optional();
const durationSeconds = z.number();
const fetchedAt = z.string();
const thumbnailUrl = z.url().optional();
const title = z.string();
const url = z.url();

const spotifyLinkMeta = z.object({
  artistName: z.string().optional(),
  description,
  durationSeconds,
  fetchedAt,
  provider: z.literal("spotify"),
  resourceType: spotifyResourceType,
  thumbnailUrl,
  title,
  url,
});

const youtubeLinkMeta = z.object({
  channelName: z.string().optional(),
  description,
  durationSeconds,
  fetchedAt,
  provider: z.literal("youtube"),
  thumbnailUrl,
  title,
  url,
});

const substackLinkMeta = z.object({
  authorName: z.string().optional(),
  description,
  durationSeconds,
  fetchedAt,
  provider: z.literal("substack"),
  thumbnailUrl,
  title,
  url,
  wordCount: z.number(),
});

const unknownLinkMeta = z.object({
  description,
  fetchedAt,
  provider: z.literal("unknown"),
  thumbnailUrl,
  title: z.string().optional(),
  url,
});

export const linkMetaSchema = z.discriminatedUnion("provider", [
  spotifyLinkMeta,
  youtubeLinkMeta,
  substackLinkMeta,
  unknownLinkMeta,
]);

export type LinkMeta = z.infer<typeof linkMetaSchema>;
