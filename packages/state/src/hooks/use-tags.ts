import { byName } from "@kompose/api/routers/tag/colors";
import type {
  CreateTagInput,
  TagSelect,
  UpdateTagInput,
} from "@kompose/api/routers/tag/contract";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  NEW_TAG_KEY,
  TAG_WRITE_KEY,
  TAGS_QUERY_KEY,
  tagsQueryOptions,
} from "../atoms/tags";
import { cachedTasks, changeTasks, TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";
import { refreshAfterLastWrite } from "./use-tasks";

export function useTags() {
  const queryClient = useQueryClient();
  const { orpc, notifyError } = useStateConfig();

  const tagsQuery = useQuery(tagsQueryOptions(orpc));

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

  /** Shows `tag` in the tag list and on every task that has it. */
  function replaceTag(tag: TagSelect) {
    queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags) =>
      tags?.map((row) => (row.id === tag.id ? tag : row)).sort(byName)
    );
    changeTasks(queryClient, (tasks) =>
      tasks.map((task) => {
        if (!task.tags.some((row) => row.id === tag.id)) {
          return task;
        }
        return {
          ...task,
          tags: task.tags
            .map((row) => (row.id === tag.id ? tag : row))
            .sort(byName),
        };
      })
    );
  }

  const createTag = useMutation({
    mutationKey: NEW_TAG_KEY,
    mutationFn: (input: CreateTagInput) => orpc.tags.create(input),
    onError: (err) => notifyError?.(err),
    onSuccess: addTag,
  });

  const editOptions = {
    mutationKey: TAG_WRITE_KEY,
    // Sent one at a time, so a failed save is undone before a later one of
    // the same tag answers.
    scope: { id: "tag-edit" },
    onSettled: () => refreshAfterLastWrite(queryClient),
  };

  async function cancelListReads() {
    // A read answered now would bring back the tag as it was.
    await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
    await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
  }

  const deleteTag = useMutation({
    ...editOptions,
    mutationFn: (id: string) => orpc.tags.delete({ id }),
    onMutate: async (id) => {
      await cancelListReads();
      const previous = cachedTag(id);
      const tasks = cachedTasks(queryClient);
      queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags) =>
        tags?.filter((tag) => tag.id !== id)
      );
      changeTasks(queryClient, (current) =>
        current.map((task) => ({
          ...task,
          tags: task.tags.filter((tag) => tag.id !== id),
        }))
      );
      return { previous, tasks };
    },
    onError: (err, id, context) => {
      notifyError?.(err);
      const { previous, tasks } = context ?? {};
      if (!previous) {
        return;
      }
      addTag(previous);
      // Back on each task that had it. What else changed on a task stays.
      const tagged = new Set(
        tasks
          ?.filter((task) => task.tags.some((tag) => tag.id === id))
          .map((task) => task.id)
      );
      changeTasks(queryClient, (current) =>
        current.map((task) =>
          !tagged.has(task.id) || task.tags.some((tag) => tag.id === id)
            ? task
            : { ...task, tags: [...task.tags, previous].sort(byName) }
        )
      );
    },
  });

  const updateTag = useMutation({
    ...editOptions,
    mutationFn: (input: UpdateTagInput) => orpc.tags.update(input),
    onMutate: async (input) => {
      await cancelListReads();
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
      // While another tag save is on its way, the tag as it shows may be
      // newer than this answer.
      if (queryClient.isMutating({ mutationKey: TAG_WRITE_KEY }) === 1) {
        replaceTag(updated);
      }
    },
  });

  return { tagsQuery, createTag, updateTag, deleteTag };
}
