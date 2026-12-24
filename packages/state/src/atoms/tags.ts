import type { AppRouterClient } from "@kompose/api/routers/index";
import type {
  CreateTagInput,
  TagSelect,
} from "@kompose/api/routers/tag/contract";
import type { QueryClient } from "@tanstack/react-query";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const TAG_WRITE_KEY = ["tags"] as const;
export const TAGS_QUERY_KEY = ["tags", "list"] as const;
export const TAG_CREATE_KEY = ["tags", "create"] as const;

/** Until a tag is made, the server can't change it or put it on a task. */
export function tagsMade(queryClient: QueryClient, ids: string[] = []) {
  return Promise.allSettled(
    queryClient
      .getMutationCache()
      .findAll({
        mutationKey: TAG_CREATE_KEY,
        predicate: ({ state }) =>
          ids.some((id) => id === (state.variables as CreateTagInput).id),
        status: "pending",
      })
      .map((making) => making.continue())
  );
}

export function byName(a: TagSelect, b: TagSelect) {
  return a.name.localeCompare(b.name);
}

/** Tags query shared by the atom below and `useTags`. */
export function tagsQueryOptions(orpc: AppRouterClient) {
  return {
    // Postgres can put "garden" after "Work": a tag just made would move.
    queryFn: async () => (await orpc.tags.list()).sort(byName),
    queryKey: TAGS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

export const tagsQueryAtom = atomWithQuery((get) =>
  tagsQueryOptions(getStateConfig(get).orpc)
);
