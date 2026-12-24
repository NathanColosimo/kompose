import type {
  CreateTagInput,
  TagSelect,
  UpdateTagInput,
} from "@kompose/api/routers/tag/contract";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Temporal } from "temporal-polyfill";
import {
  TAG_CREATE_KEY,
  TAG_WRITE_KEY,
  TAGS_QUERY_KEY,
  tagsMade,
  tagsQueryOptions,
} from "../atoms/tags";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";
import { errorMessage } from "../errors";
import { refreshQueries } from "../refresh-queries";

/** Sent one after the other, so the server ends on the last. */
const TAG_CHANGE_SCOPE = { id: "tag-change" };

function byName(a: TagSelect, b: TagSelect) {
  return a.name.localeCompare(b.name);
}

export function useTags() {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();

  const tagsQuery = useQuery({
    ...tagsQueryOptions(orpc),
    placeholderData: keepPreviousData,
  });

  function cachedTag(id: string) {
    return queryClient
      .getQueryData<TagSelect[]>(TAGS_QUERY_KEY)
      ?.find((tag) => tag.id === id);
  }

  function addTag(tag: TagSelect) {
    // Before the first load there is no list, and this one alone isn't it.
    queryClient.setQueryData<TagSelect[]>(
      TAGS_QUERY_KEY,
      (tags) =>
        tags && [...tags.filter((row) => row.id !== tag.id), tag].sort(byName)
    );
  }

  function removeTag(id?: string) {
    queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags) =>
      tags?.filter((tag) => tag.id !== id)
    );
  }

  function replaceTag(tag: TagSelect) {
    queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags) =>
      tags?.map((row) => (row.id === tag.id ? tag : row)).sort(byName)
    );
  }

  // A list read during a save would lack it.
  function reloadAfterLastSave() {
    if (queryClient.isMutating({ mutationKey: TAG_WRITE_KEY }) === 1) {
      refreshQueries(queryClient, TAGS_QUERY_KEY);
    }
  }

  const createTag = useMutation({
    mutationKey: TAG_CREATE_KEY,
    mutationFn: (input: CreateTagInput) => orpc.tags.create(input),
    // A tag that comes with its ID shows, and can go on a task, at once.
    onMutate: async ({ id, ...input }) => {
      if (!id) {
        return;
      }
      await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
      const now = Temporal.Now.instant();
      addTag({
        color: null,
        createdAt: now,
        updatedAt: now,
        userId: "optimistic",
        ...input,
        id,
      });
    },
    onError: (err, { id, name }) => {
      // Its task may be saved and closed by now, so this names the tag.
      notifyError?.(
        new Error(`Couldn't make the tag “${name}”. ${errorMessage(err)}`, {
          cause: err,
        })
      );
      removeTag(id);
    },
    onSuccess: (tag, { id }) => {
      // One with its ID shows already, and may have been changed since.
      if (!id) {
        addTag(tag);
      }
    },
    onSettled: reloadAfterLastSave,
  });

  const deleteTag = useMutation({
    mutationFn: async (id: string) => {
      const [made] = await tagsMade(queryClient, [id]);
      return made?.status === "rejected" ? null : orpc.tags.delete({ id });
    },
    mutationKey: TAG_WRITE_KEY,
    scope: TAG_CHANGE_SCOPE,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
      const previous = cachedTag(id);
      removeTag(id);
      return previous;
    },
    onError: (err, _id, previous) => {
      notifyError?.(err);
      if (previous) {
        addTag(previous);
      }
    },
    onSettled: reloadAfterLastSave,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
  });

  const updateTag = useMutation({
    mutationFn: async (input: UpdateTagInput) => {
      const [made] = await tagsMade(queryClient, [input.id]);
      return made?.status === "rejected" ? null : orpc.tags.update(input);
    },
    mutationKey: TAG_WRITE_KEY,
    scope: TAG_CHANGE_SCOPE,
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
      const previous = cachedTag(input.id);
      if (previous) {
        replaceTag({ ...previous, ...input });
      }
      return previous;
    },
    onError: (err, _input, previous) => {
      notifyError?.(err);
      if (previous) {
        replaceTag(previous);
      }
    },
    onSettled: reloadAfterLastSave,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
  });

  return { tagsQuery, createTag, updateTag, deleteTag };
}
