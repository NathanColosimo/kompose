import type { LinkMeta } from "@kompose/api/routers/task/contract";

const PROVIDER_LABELS: Record<string, string> = {
  spotify: "Spotify",
  substack: "Substack",
  unknown: "Link",
  youtube: "YouTube",
};

export function getProviderLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? "Link";
}

/** Its page's title, or its address ("nytimes.com/recipes") without one. */
export function getLinkTitle(meta: LinkMeta): string {
  return (
    meta.title ||
    // As text: a saved link can be one the URL parser refuses.
    meta.url.replace(
      /^https?:[\\/]*(?:[^\\/?#]*@)?(?:www\.)?|\/?(?:[?#].*)?$/giu,
      ""
    )
  );
}

export function getLinkDurationMinutes(meta: LinkMeta): number | null {
  return "durationSeconds" in meta && meta.durationSeconds > 0
    ? Math.ceil(meta.durationSeconds / 60)
    : null;
}

export function getLinkWordCount(meta: LinkMeta): number | null {
  return "wordCount" in meta && meta.wordCount > 0 ? meta.wordCount : null;
}

/** Deduplicate links by URL — later entries win when URLs collide */
export function dedupeLinks(links: LinkMeta[]): LinkMeta[] {
  const map = new Map<string, LinkMeta>();
  for (const link of links) {
    map.set(link.url, link);
  }
  return [...map.values()];
}

const WEB_ADDRESS = /^https?:\/\/\S+$/u;

/** A phone's keyboard starts a line with "Https://". */
const SCHEME = /^https?:/iu;

/** "example.com/menu": most people leave out the "https://". */
const WITHOUT_SCHEME =
  /^(?:[\p{L}\p{M}\p{N}_-]+\.)+\p{L}[\p{L}\p{M}\p{N}-]+(?::\d+)?(?:[/?#]\S*)?$/u;

/** The web address in what was typed, or null when it isn't one. */
export function webAddress(typed: string): string | null {
  const text = typed.trim();
  const address = WITHOUT_SCHEME.test(text)
    ? `https://${text}`
    : text.replace(SCHEME, (scheme) => scheme.toLowerCase());
  try {
    return WEB_ADDRESS.test(address) && new URL(address).hostname
      ? address
      : null;
  } catch {
    // "https://host:abc"
    return null;
  }
}
