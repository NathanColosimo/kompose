import type {
  CreateTagInput,
  TagSelect,
  UpdateTagInput,
} from "@kompose/api/routers/tag/contract";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { TAGS_QUERY_KEY, tagsQueryOptions } from "../atoms/tags";
import { TASK_WRITE_KEY, TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";
import { refreshAfterLastWrite } from "./use-tasks";

// Under the task writes' key: a tag save changes what the task list shows,
// so a list read waits for it as it does for a task save.
const TAG_WRITE_KEY = [...TASK_WRITE_KEY, "tags"];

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

  /** Shows `tag` in the tag list and on every task that has it. */
  function replaceTag(tag: TagSelect) {
    queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags) =>
      tags?.map((row) => (row.id === tag.id ? tag : row)).sort(byName)
    );
    queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (tasks) =>
      tasks?.map((task) => {
        if (!task.tags.some((row) => row.id === tag.id)) {
          return task;
        }
        return {
          ...task,
          tags: task.tags.map((row) => (row.id === tag.id ? tag : row)),
        };
      })
    );
  }

  const createTag = useMutation({
    mutationFn: (input: CreateTagInput) => orpc.tags.create(input),
    onError: (err) => notifyError?.(err),
    onSuccess: addTag,
  });

  const deleteTag = useMutation({
    mutationKey: TAG_WRITE_KEY,
    // Sent one at a time, so a failed save is undone before a later one of
    // the same tag answers.
    scope: { id: "tag-edit" },
    mutationFn: (id: string) => orpc.tags.delete({ id }),
    onMutate: async (id) => {
      // A read answered now would bring back the tag as it was.
      await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
      const previous = cachedTag(id);
      const tasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);
      queryClient.setQueryData<TagSelect[]>(TAGS_QUERY_KEY, (tags) =>
        tags?.filter((tag) => tag.id !== id)
      );
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (current) =>
        current?.map((task) => ({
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
      // Back where each task had it. What else changed on a task stays.
      const tagIndexByTask = new Map(
        tasks?.map((task) => [
          task.id,
          task.tags.findIndex((tag) => tag.id === id),
        ])
      );
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (current) =>
        current?.map((task) => {
          const index = tagIndexByTask.get(task.id) ?? -1;
          return index === -1 || task.tags.some((tag) => tag.id === id)
            ? task
            : { ...task, tags: task.tags.toSpliced(index, 0, previous) };
        })
      );
    },
    onSettled: () => refreshAfterLastWrite(queryClient),
  });

  const updateTag = useMutation({
    mutationKey: TAG_WRITE_KEY,
    // Sent one at a time, so a failed save is undone before a later one of
    // the same tag answers.
    scope: { id: "tag-edit" },
    mutationFn: (input: UpdateTagInput) => orpc.tags.update(input),
    onMutate: async (input) => {
      // A read answered now would bring back the tag as it was.
      await queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY });
      await queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY });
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
    onSettled: () => refreshAfterLastWrite(queryClient),
  });

  return { tagsQuery, createTag, updateTag, deleteTag };
}
