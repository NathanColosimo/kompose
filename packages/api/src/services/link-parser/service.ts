import { Context, Effect, Layer } from "effect";
import { spotifyResolver } from "./providers/spotify";
import { substackResolver } from "./providers/substack";
import { parseUnknownLink } from "./providers/unknown";
import { youtubeResolver } from "./providers/youtube";
import { normalizeLinkMetaText } from "./types";

/**
 * Metadata from the first resolver that matches, else the page's Open Graph
 * tags. Every fetch goes through the SSRF-checked helpers in `fetch.ts`.
 */
const parseLink = Effect.fn("LinkParserService.parseLink")(function* (
  url: string
) {
  yield* Effect.log("Parsing link", { url });

  const parsed = new URL(url);
  const lookup =
    spotifyResolver(parsed, url) ??
    youtubeResolver(parsed, url) ??
    substackResolver(parsed, url) ??
    parseUnknownLink(url);
  return normalizeLinkMetaText(yield* lookup);
});

export class LinkParserService extends Context.Service<LinkParserService>()(
  "LinkParserService",
  {
    make: Effect.succeed({ parseLink }),
  }
) {
  static readonly layer = Layer.effect(this, this.make);
}
