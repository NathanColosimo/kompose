import {
  linkMetadataByUrl,
  useLinkMetadata,
  useSettledLinks,
} from "@kompose/state/hooks/use-link-metadata";

export function useTaskLinkMetadata(links: string[]) {
  const settled = useSettledLinks(links, []);
  // A deleted link must disappear even while another is still settling.
  const linkQueries = useLinkMetadata(
    settled.filter((url) => links.includes(url))
  );
  return { linkMetaMap: linkMetadataByUrl(linkQueries), linkQueries };
}
