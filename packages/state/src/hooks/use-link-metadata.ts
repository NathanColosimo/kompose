import { useQueries } from "@tanstack/react-query";
import { useStateConfig } from "../config";
import { useSettled } from "./use-settled";

export function useLinkMetadata(links: string[]) {
  const { orpc } = useStateConfig();
  const urls = [...new Set(links)];
  return useQueries({
    combine: (results) =>
      results.map((result, index) => ({
        data: result.data,
        isPending: result.isPending,
        url: urls[index],
      })),
    queries: urls.map((url) => ({
      queryFn: ({ signal }) => orpc.tasks.parseLink({ url }, { signal }),
      queryKey: ["link-meta", url],
      retry: false,
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
}

/** Wait for typing to stop so we don't look up every prefix of a URL. */
export function useSettledLinks(links: string[], initialLinks?: string[]) {
  const text = useSettled(links.join("\n"), 500, initialLinks?.join("\n"));
  return text ? text.split("\n") : [];
}

export function linkMetadataByUrl(queries: ReturnType<typeof useLinkMetadata>) {
  return Object.fromEntries(
    queries.flatMap(({ data, url }) =>
      url && data ? [[url, data] as const] : []
    )
  );
}
