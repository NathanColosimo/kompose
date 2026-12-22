import type { AppRouterClient } from "@kompose/api/routers/index";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const TAGS_QUERY_KEY = ["tags", "list"] as const;
export const TAG_CREATE_KEY = ["tags", "create"] as const;

/** Tags query shared by the atom below and `useTags`. */
export function tagsQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: () => orpc.tags.list(),
    queryKey: TAGS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

export const tagsQueryAtom = atomWithQuery((get) =>
  tagsQueryOptions(getStateConfig(get).orpc)
);
