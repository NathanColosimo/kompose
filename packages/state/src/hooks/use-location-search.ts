import type { LocationSuggestion } from "@kompose/api/routers/maps/contract";
import { MIN_QUERY_LENGTH } from "@kompose/api/routers/maps/search";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useStateConfig } from "../config";

const DEBOUNCE_MS = 250;

export function useLocationSearch(query: string) {
  const { orpc } = useStateConfig();
  const trimmed = query.trim();
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setDebounced(trimmed);
      return;
    }

    const handle = setTimeout(() => {
      setDebounced(trimmed);
    }, DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [trimmed]);

  return useQuery<LocationSuggestion[]>({
    enabled: debounced.length >= MIN_QUERY_LENGTH,
    gcTime: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
    queryFn: async () =>
      await orpc.maps.search({
        query: debounced,
      }),
    queryKey: ["maps-search", debounced],
    staleTime: 5 * 60 * 1000,
  });
}
