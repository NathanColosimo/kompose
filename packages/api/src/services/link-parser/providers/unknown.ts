import type { LinkMeta } from "@kompose/db/schema/link";
import { Effect } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";
import { fetchText } from "../fetch";
import { decodeHtmlEntities } from "../types";

/** Accept property/name and content in either attribute order. */
function extractMeta(html: string, attr: string): string | undefined {
  // Up to an attribute of the same tag. Past the tag's end, a search from
  // every tag of a page that closes none took minutes.
  const skip = `(?:"[^"]*"|'[^']*'|[^"'<>])*?`;
  const regex = new RegExp(
    `<meta\\s(?=${skip}(?:property|name)=["']${attr}["'])${skip}content=(?:"([^"]*)"|'([^']*)')`,
    "iu"
  );
  const match = html.match(regex);
  return match?.[1] ?? match?.[2];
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
    // An empty or relative address would fail `linkMetaSchema`, and the title with it.
    thumbnailUrl: z
      .url()
      .safeParse(decodeHtmlEntities(extractMeta(html, "og:image") ?? "")).data,
    title: extractMeta(html, "og:title"),
    url,
  };

  return result;
});
