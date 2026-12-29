import type { LinkMeta } from "./contract";

/** Keep each URL's first position and its last metadata. */
export function dedupeLinks(links: LinkMeta[]): LinkMeta[] {
  const byUrl = new Map<string, LinkMeta>();
  for (const link of links) {
    byUrl.set(link.url, link);
  }
  return [...byUrl.values()];
}
