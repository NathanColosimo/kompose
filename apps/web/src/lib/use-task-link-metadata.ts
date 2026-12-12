import type { LinkMeta } from "@kompose/api/routers/task/contract";
import { useLinkMetadata } from "@kompose/state/hooks/use-link-metadata";
import { useEffect, useState } from "react";
// Don't request each prefix of a URL as it is typed.
export function useTaskLinkMetadata(links: string[]) {
  const [debouncedUrls, setDebouncedUrls] = useState<string[]>([]);
  const urlText = links.join("\n");
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedUrls(urlText ? urlText.split("\n") : []);
    }, 500);
    return () => clearTimeout(timer);
  }, [urlText]);
  const linkQueries = useLinkMetadata(
    debouncedUrls.filter((url) => links.includes(url))
  );
  const linkMetaMap: Record<string, LinkMeta> = {};
  for (const { url, data } of linkQueries) {
    if (data) {
      linkMetaMap[url] = data;
    }
  }

  return { linkMetaMap, linkQueries };
}
