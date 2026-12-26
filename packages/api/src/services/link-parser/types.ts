import type { LinkMeta } from "@kompose/db/schema/link";
import type { Effect } from "effect";
import { Schema } from "effect";

/** No match lets the next provider try. A matched provider owns any failure. */
export type LinkResolver = (
  parsed: URL,
  url: string
) => Effect.Effect<LinkMeta, LinkParseError> | undefined;

/** `message` describes the failure for logs, so users get a fixed one. */
export class LinkParseError extends Schema.TaggedError<LinkParseError>()(
  "LinkParseError",
  {
    cause: Schema.optional(Schema.Unknown),
    message: Schema.String,
    url: Schema.String,
  }
) {}

const FIFTEEN_MINUTES_SECS = 900;

const HTML_ENTITY_MAP: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "...",
  ldquo: '"',
  lsquo: "'",
  lt: "<",
  mdash: "--",
  nbsp: " ",
  ndash: "-",
  quot: '"',
  rdquo: '"',
  rsquo: "'",
};

/** `String.fromCodePoint` throws past it. */
const MAX_CODE_POINT = 0x10_ff_ff;

function decodeEntity(entity: string): string {
  if (entity.startsWith("#")) {
    const codePoint = entity.startsWith("#x")
      ? Number.parseInt(entity.slice(2), 16)
      : Number.parseInt(entity.slice(1), 10);
    // Also false for NaN. Postgres can't store U+0000. Surrogate halves pass,
    // since some pages write an emoji as two codes.
    return codePoint > 0 && codePoint <= MAX_CODE_POINT
      ? String.fromCodePoint(codePoint)
      : `&${entity};`;
  }

  return HTML_ENTITY_MAP[entity] ?? `&${entity};`;
}

export function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(?<entity>#x?[0-9a-fA-F]+|[a-zA-Z]+);/gu,
    (_, entity: string) => decodeEntity(entity)
  );
}

/** Puts "�" for what Postgres can't store: U+0000, and half of an emoji. */
function toStorable(value: string): string {
  return value.toWellFormed().replaceAll("\0", "\uFFFD");
}

function decodeOptionalString(value: string | undefined): string | undefined {
  return value ? toStorable(decodeHtmlEntities(value)) : value;
}

export function normalizeLinkMetaText<T extends LinkMeta>(meta: T): T {
  const { thumbnailUrl = "" } = meta;
  const normalized = {
    ...meta,
    description: decodeOptionalString(meta.description),
    // Left out rather than repaired, which would give a broken address.
    thumbnailUrl:
      toStorable(thumbnailUrl) === thumbnailUrl ? meta.thumbnailUrl : undefined,
    title: decodeOptionalString(meta.title),
    // Substack sends its own address for the post.
    url: toStorable(meta.url),
  };

  if ("artistName" in normalized) {
    normalized.artistName = decodeOptionalString(normalized.artistName);
  }
  if ("channelName" in normalized) {
    normalized.channelName = decodeOptionalString(normalized.channelName);
  }
  if ("authorName" in normalized) {
    normalized.authorName = decodeOptionalString(normalized.authorName);
  }

  return normalized;
}

/** Round seconds to the nearest 15-minute increment */
export function roundToNearest15Min(seconds: number): number {
  return Math.round(seconds / FIFTEEN_MINUTES_SECS) * FIFTEEN_MINUTES_SECS;
}
