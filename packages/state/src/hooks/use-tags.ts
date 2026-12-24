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
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { useStateConfig } from "../config";

const TAG_WRITE_KEY = ["tags", "write"];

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

  /** Puts `tag` in place of the one with `id`, or with null takes it away:
   * in the list and in the copy inside each task, which rows and calendar
   * blocks draw. */
  function showTag(id: string, tag: TagSelect | null) {
    const shown = (rows: TagSelect[]) =>
      rows.flatMap((row) => (row.id === id ? (tag ?? []) : row));
    queryClient.setQueryData<TagSelect[]>(
      TAGS_QUERY_KEY,
      (tags) => tags && shown(tags).sort(byName)
    );
    queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (tasks) =>
      tasks?.map((task) => ({ ...task, tags: shown(task.tags) }))
    );
  }

  /** A read answered now would bring back the tag as it was. */
  function cancelReads() {
    return Promise.all([
      queryClient.cancelQueries({ queryKey: TAGS_QUERY_KEY }),
      queryClient.cancelQueries({ queryKey: TASKS_QUERY_KEY }),
    ]);
  }

  // Tag saves are sent one at a time, so a failed one is undone before a
  // later save of the same tag answers. The task list is read again once,
  // after the last of them: a read while another is on its way would show
  // that one's tag as it was.
  const writeOptions = {
    mutationKey: TAG_WRITE_KEY,
    scope: { id: "tag-edit" },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: TAG_WRITE_KEY }) === 1) {
        queryClient.invalidateQueries({ queryKey: TASKS_QUERY_KEY });
      }
    },
  };

  const createTag = useMutation({
    mutationFn: (input: CreateTagInput) => orpc.tags.create(input),
    onError: (err) => notifyError?.(err),
    onSuccess: addTag,
  });

  const deleteTag = useMutation({
    ...writeOptions,
    mutationFn: (id: string) => orpc.tags.delete({ id }),
    onMutate: async (id) => {
      await cancelReads();
      const previous = cachedTag(id);
      const tasks = queryClient.getQueryData<Task[]>(TASKS_QUERY_KEY);
      showTag(id, null);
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
      const places = new Map(
        tasks?.map((task) => [
          task.id,
          task.tags.findIndex((tag) => tag.id === id),
        ])
      );
      queryClient.setQueryData<Task[]>(TASKS_QUERY_KEY, (current) =>
        current?.map((task) => {
          const index = places.get(task.id) ?? -1;
          return index === -1 || task.tags.some((tag) => tag.id === id)
            ? task
            : { ...task, tags: task.tags.toSpliced(index, 0, previous) };
        })
      );
    },
  });

  const updateTag = useMutation({
    ...writeOptions,
    mutationFn: (input: UpdateTagInput) => orpc.tags.update(input),
    onMutate: async (input) => {
      await cancelReads();
      const previous = cachedTag(input.id);
      if (previous) {
        showTag(input.id, { ...previous, ...input });
      }
      return previous;
    },
    onError: (err, _input, previous) => {
      notifyError?.(err);
      if (previous) {
        showTag(previous.id, previous);
      }
    },
    onSuccess: (updated) => {
      // While another tag save is on its way, the tag as it shows may be
      // newer than this answer.
      if (queryClient.isMutating({ mutationKey: TAG_WRITE_KEY }) === 1) {
        showTag(updated.id, updated);
      }
    },
  });

  return { tagsQuery, createTag, updateTag, deleteTag };
}
