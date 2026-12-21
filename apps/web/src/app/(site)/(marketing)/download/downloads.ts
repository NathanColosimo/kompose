import { z } from "zod";
import type { DownloadLinks } from "./platform";
import { repo, repositoryUrl } from "./platform";

const releasesUrl = `${repositoryUrl}/releases`;
const appId = 6_758_686_785;

const releaseSchema = z.object({
  tag_name: z.string().regex(/^v\d+\.\d+\.\d+$/u),
  assets: z.array(z.object({ name: z.string() })),
});
const lookupSchema = z.object({
  results: z.array(z.object({ trackId: z.number() })),
});

export function desktopLinks(data: unknown): DownloadLinks {
  const { tag_name: tag, assets } = releaseSchema.parse(data);
  const links: DownloadLinks = {};
  const names = new Set(assets.map((asset) => asset.name));
  const suffixes = {
    mac: "arm64.dmg",
    windows: "x64.exe",
    linux: "x86_64.AppImage",
  };
  for (const platform of ["mac", "windows", "linux"] as const) {
    const file = `Kompose-${tag.slice(1)}-${suffixes[platform]}`;
    if (names.has(file)) {
      links[platform] = `${releasesUrl}/download/${tag}/${file}`;
    }
  }
  return links;
}

export function iPhoneLink(data: unknown) {
  if (lookupSchema.parse(data).results.some((app) => app.trackId === appId)) {
    return `https://apps.apple.com/app/id${appId}`;
  }
}

async function readListing(url: string): Promise<unknown> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(3500),
    next: { revalidate: 900 },
  });
  if (!response.ok) {
    throw new Error(`Listing unavailable (${response.status})`);
  }
  return response.json();
}

export async function getDownloads() {
  // An outage at either store must leave the other platform links usable.
  const [desktop, apple] = await Promise.allSettled([
    readListing(`https://api.github.com/repos/${repo}/releases/latest`).then(
      desktopLinks
    ),
    readListing(`https://itunes.apple.com/lookup?id=${appId}`).then(iPhoneLink),
  ]);
  const links: DownloadLinks =
    desktop.status === "fulfilled" ? desktop.value : {};
  if (apple.status === "fulfilled" && apple.value) {
    links.ios = apple.value;
  }
  return {
    links,
    releasesUrl,
    desktopUnavailable: desktop.status === "rejected",
    storeUnavailable: apple.status === "rejected",
  };
}
