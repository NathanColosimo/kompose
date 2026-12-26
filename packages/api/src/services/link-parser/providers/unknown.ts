import type { LinkMeta } from "@kompose/db/schema/link";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";
import { fetchText } from "../fetch";
import { decodeHtmlEntities } from "../types";

/**
 * Passes earlier values whole, so text that mentions `content=` isn't taken for
 * the attribute. As in a browser, only a quote after `=` opens a value.
 */
const EARLIER_ATTRIBUTES = `(?:[^>=]|=(?:"[^">]*"|'[^'>]*'|(?!["'])))*?`;
/** Ends at the quote that opened it, so an apostrophe doesn't cut it short. */
const CONTENT = `${EARLIER_ATTRIBUTES}content=(?:"([^"]*)"|'([^']*)')`;

/** Accept property/name and content in either attribute order. */
function extractMeta(html: string, attr: string): string | undefined {
  const key = `(?:property|name)=["']${attr}["']`;
  const regex = new RegExp(
    `<meta\\s+(?:[^>]*?${key}${CONTENT}|${CONTENT}[^>]*?${key})`,
    "iu"
  );
  const values = html.match(regex)?.slice(1);
  return values?.find((value) => value !== undefined);
}

/**
 * The page's picture, unless the contract would refuse its address. A relative
 * one isn't resolved: after a redirect, the link is the wrong base for it.
 */
function extractImage(html: string): string | undefined {
  const image = decodeHtmlEntities(extractMeta(html, "og:image") ?? "");
  // Half of an emoji's two codes decodes to text that Postgres can't store.
  return image.isWellFormed() ? z.url().safeParse(image).data : undefined;
}

export const parseUnknownLink = Effect.fn("Unknown.parseLink")(function* (
  url: string
) {
  const html = yield* fetchText({
    label: "Page",
    link: url,
    request: HttpClientRequest.get(url, {
      accept: "text/html",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; KomposeBot/1.0; +https://kompose.app)",
      },
    }),
  });

  const result: LinkMeta & { provider: "unknown" } = {
    description: extractMeta(html, "og:description"),
    fetchedAt: new Date().toISOString(),
    provider: "unknown",
    thumbnailUrl: extractImage(html),
    title: extractMeta(html, "og:title"),
    url,
  };

  return result;
});
