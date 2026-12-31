import type { LocationSuggestion } from "@kompose/api/routers/maps/contract";
import { MIN_QUERY_LENGTH } from "@kompose/api/routers/maps/search";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useStateConfig } from "../config";

const DEBOUNCE_MS = 250;

export function useLocationSearch(query: string) {
  const { orpc } = useStateConfig();
  const trimmed = query.trim();
  const canSearch = trimmed.length >= MIN_QUERY_LENGTH;
  const [debounced, setDebounced] = useState("");
  const [search, setSearch] = useState(0);

  // Emptied, the field starts a new search, or typing again would first show
  // the last one's results.
  if (!canSearch && debounced) {
    setDebounced("");
    setSearch(search + 1);
  }

  useEffect(() => {
    if (!canSearch) {
      return;
    }

    const handle = setTimeout(() => {
      setDebounced(trimmed);
    }, DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [canSearch, trimmed]);

  const results = useQuery<LocationSuggestion[]>({
    enabled: debounced.length >= MIN_QUERY_LENGTH,
    gcTime: 10 * 60 * 1000,
    meta: { search },
    // The last results stay up while more is typed.
    placeholderData: (last, lastQuery) =>
      lastQuery?.meta?.search === search ? last : undefined,
    queryFn: () => orpc.maps.search({ query: debounced }),
    queryKey: ["maps-search", debounced],
    staleTime: 5 * 60 * 1000,
  });
  // Hide previous results as soon as the typed query is too short.
  return { canSearch, results };
}
