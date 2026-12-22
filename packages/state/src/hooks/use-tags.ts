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
import { useSetAtom } from "jotai";
import { keptRowsAtom } from "../atoms/kept-rows";
import { TAGS_QUERY_KEY, tagsQueryOptions } from "../atoms/tags";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";

function byName(a: TagSelect, b: TagSelect) {
  return a.name.localeCompare(b.name);
}

export function useTags() {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();
  const setKeptRows = useSetAtom(keptRowsAtom);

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
    if (cachedTag(tag.id)) {
      return;
    }
    queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags = []) =>
      [...tags, tag].sort(byName)
    );
  }

  function replaceTag(tag: TagSelect) {
    queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags) =>
      tags?.map((row) => (row.id === tag.id ? tag : row)).sort(byName)
    );
  }

  const createTag = useMutation({
    mutationFn: (input: CreateTagInput) => orpc.tags.create(input),
    onError: (err) => notifyError?.(err),
    onSuccess: addTag,
  });

  const deleteTag = useMutation({
    mutationFn: (id: string) => orpc.tags.delete({ id }),
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
      const previous = cachedTag(id);
      queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (old) =>
        old?.filter((tag) => tag.id !== id)
      );
      // A kept row keeps a deleted tag's list. That's for one deleted
      // elsewhere: here it goes at once.
      setKeptRows(new Map());
      return previous;
    },
    onError: (err, _id, previous) => {
      notifyError?.(err);
      if (previous) {
        addTag(previous);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
  });

  const updateTag = useMutation({
    mutationFn: (input: UpdateTagInput) => orpc.tags.update(input),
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
    onSuccess: (updated) => {
      replaceTag(updated);
      queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
    },
  });

  return { tagsQuery, createTag, updateTag, deleteTag };
}
