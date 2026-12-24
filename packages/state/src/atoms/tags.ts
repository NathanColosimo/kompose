import type { AppRouterClient } from "@kompose/api/routers/index";
import type { TagSelect } from "@kompose/api/routers/tag/contract";
import type { QueryFunctionContext } from "@tanstack/react-query";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";

export const TAG_WRITE_KEY = ["tags"] as const;
export const TAGS_QUERY_KEY = ["tags", "list"] as const;

export function byName(a: TagSelect, b: TagSelect) {
  return a.name.localeCompare(b.name);
}

/**
 * Tags query shared by the atom below and `useTags`. Sorted here, as the
 * database can order capitals and accents another way.
 */
export function tagsQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: async ({ client }: QueryFunctionContext) => {
      const tags = (await orpc.tags.list()).sort(byName);
      // An answer that lands during a save doesn't have it yet. The last
      // save to finish reloads the list.
      return client.isMutating({ mutationKey: TAG_WRITE_KEY })
        ? (client.getQueryData<typeof tags>(TAGS_QUERY_KEY) ?? tags)
        : tags;
    },
    queryKey: TAGS_QUERY_KEY,
    staleTime: 1000 * 60 * 5,
  };
}

export const tagsQueryAtom = atomWithQuery((get) =>
  tagsQueryOptions(getStateConfig(get).orpc)
);
