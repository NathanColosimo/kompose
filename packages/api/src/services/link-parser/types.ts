import type { LinkMeta } from "@kompose/db/schema/link";
import type { Effect } from "effect";
import { Schema } from "effect";
import type { PublicError } from "../../errors";

/**
 * Turns the URLs of one site into link metadata. `LinkParserService` asks
 * each resolver in turn and falls back to the page's Open Graph tags.
 * See documents/link-parsing.md.
 */
export interface LinkResolver {
  matches: (url: URL) => boolean;
  resolve: (url: string) => Effect.Effect<LinkMeta, LinkParseError>;
}

export class LinkParseError extends Schema.TaggedError<LinkParseError>()(
  "LinkParseError",
  {
    cause: Schema.optional(Schema.Unknown),
    message: Schema.String,
    url: Schema.String,
  }
) {
  /** `message` describes the failure for logs, so users get a fixed one. */
  get publicError(): PublicError {
    return {
      code: "UNPROCESSABLE_CONTENT",
      message: "Couldn't load details for this link.",
    };
  }
}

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

function decodeEntity(entity: string): string {
  if (entity.startsWith("#x") || entity.startsWith("#X")) {
    const codePoint = Number.parseInt(entity.slice(2), 16);
    return Number.isNaN(codePoint)
      ? `&${entity};`
      : String.fromCodePoint(codePoint);
  }

  if (entity.startsWith("#")) {
    const codePoint = Number.parseInt(entity.slice(1), 10);
    return Number.isNaN(codePoint)
      ? `&${entity};`
      : String.fromCodePoint(codePoint);
  }

  return HTML_ENTITY_MAP[entity] ?? `&${entity};`;
}

export function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(?<entity>#x?[0-9a-fA-F]+|[a-zA-Z]+);/gu,
    (_, entity: string) => decodeEntity(entity)
  );
}

function decodeOptionalString(value: string | undefined): string | undefined {
  return value ? decodeHtmlEntities(value) : value;
}

export function normalizeLinkMetaText<T extends LinkMeta>(meta: T): T {
  const normalized = {
    ...meta,
    description: decodeOptionalString(meta.description),
    title: decodeOptionalString(meta.title),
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
