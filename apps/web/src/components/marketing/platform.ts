export const repo = "NathanColosimo/kompose";
export const repositoryUrl = `https://github.com/${repo}`;

export type Platform = "mac" | "windows" | "linux" | "ios";
export type DownloadLinks = Partial<Record<Platform, string>>;

const appleMobile = /iPhone|iPad|iPod/u;

export function detectPlatform(
  userAgent: string,
  touchPoints: number
): Platform | null {
  // Android includes Linux, and iPadOS can request the Mac version of a site.
  if (userAgent.includes("Android") || userAgent.includes("CrOS")) {
    return null;
  }
  if (
    appleMobile.test(userAgent) ||
    (userAgent.includes("Macintosh") && touchPoints > 1)
  ) {
    return "ios";
  }
  if (userAgent.includes("Macintosh")) {
    return "mac";
  }
  if (userAgent.includes("Windows NT")) {
    return "windows";
  }
  return userAgent.includes("Linux") ? "linux" : null;
}
