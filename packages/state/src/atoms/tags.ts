import type { AppRouterClient } from "@kompose/api/routers/index";
import type { QueryFunctionContext } from "@tanstack/react-query";
import { atomWithQuery } from "jotai-tanstack-query";
import { getStateConfig } from "../config";
import { TASK_WRITE_KEY } from "./tasks";

// Under the task writes' key: a tag save changes what the task list shows,
// so a list read waits for it as it does for a task save.
export const TAG_WRITE_KEY = [...TASK_WRITE_KEY, "tags"];
export const NEW_TAG_KEY = ["new-tag"];
export const TAGS_QUERY_KEY = ["tags", "list"] as const;

/** Tags query shared by the atom below and `useTags`. */
export function tagsQueryOptions(orpc: AppRouterClient) {
  return {
    queryFn: async ({ client }: QueryFunctionContext) => {
      const tags = await orpc.tags.list();
      // Keeps what's still being saved, as the task list does.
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
