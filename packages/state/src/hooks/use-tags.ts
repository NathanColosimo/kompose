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
import { TAG_WRITE_KEY, TAGS_QUERY_KEY, tagsQueryOptions } from "../atoms/tags";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";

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

  function reloadAfterLastSave() {
    if (queryClient.isMutating({ mutationKey: TAG_WRITE_KEY }) === 1) {
      queryClient.invalidateQueries({ queryKey: TAGS_QUERY_KEY });
    }
  }

  const createTag = useMutation({
    mutationFn: (input: CreateTagInput) => orpc.tags.create(input),
    mutationKey: TAG_WRITE_KEY,
    onError: (err) => notifyError?.(err),
    onSettled: reloadAfterLastSave,
    onSuccess: addTag,
  });

  const deleteTag = useMutation({
    mutationFn: (id: string) => orpc.tags.delete({ id }),
    mutationKey: TAG_WRITE_KEY,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
      const previous = cachedTag(id);
      queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (old) =>
        old?.filter((tag) => tag.id !== id)
      );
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
    mutationFn: (input: UpdateTagInput) => orpc.tags.update(input),
    mutationKey: TAG_WRITE_KEY,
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
