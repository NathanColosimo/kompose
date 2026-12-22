"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import type { QueryClient } from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import type { ChecklistItem, TakenItem } from "../checklist";
import {
  readChecklist,
  takenItem,
  withItem,
  withoutItem,
  writeChecklist,
} from "../checklist";
import { errorMessage } from "../errors";
import { useTaskMutations } from "./use-tasks";

/** An agent's list, such as "* [X] Pack", as the form writes it. */
function asWritten(description: string) {
  const { items, notes } = readChecklist(description);
  return writeChecklist(items, notes);
}

/**
 * A task's saved description, read anew. A live update stops a read and
 * starts the next, so it waits for the last.
 */
async function readSaved(client: QueryClient, id: string): Promise<string> {
  await client.refetchQueries(
    { queryKey: TASKS_QUERY_KEY },
    { cancelRefetch: false }
  );
  if (client.isFetching({ queryKey: TASKS_QUERY_KEY }) > 0) {
    return readSaved(client, id);
  }
  const tasks = client.getQueryData<Task[]>(TASKS_QUERY_KEY);
  return tasks?.find((each) => each.id === id)?.description ?? "";
}

/**
 * The checklist in a task's form. An item that becomes a subtask leaves the
 * form at once, but the saved list only once its subtask is in: until then
 * its text is nowhere else.
 */
export function useTaskChecklist({
  changeDescription,
  description,
  onSubtaskFailed,
  task,
}: {
  /** Changes the form's description. Called last, so it can draw the rest too. */
  changeDescription: (change: (current: string) => string) => void;
  /** As the form has it. */
  description: string;
  onSubtaskFailed: (title: string, message: string) => void;
  task: Task | null;
}) {
  const queryClient = useQueryClient();
  const { createTask, updateTask } = useTaskMutations();
  const [movingItems, setMovingItems] = useState<
    (TakenItem & { isSubtaskIn: boolean })[]
  >([]);
  const saved = task?.description ?? "";

  /** A form's description as it is to be saved: with the items whose subtask isn't in. */
  function withMovingItems(shown: string) {
    return movingItems
      .filter(({ isSubtaskIn }) => !isSubtaskIn)
      .reduceRight(withItem, shown);
  }

  /** The saved description as the form shows it. */
  const shownSaved = movingItems.reduce(
    (current, { item }) => withoutItem(current, item),
    saved
  );

  /** One after the other: two reading one list would each keep the other's item. */
  const takeOffSaved = useMutation({
    mutationFn: async ({ id, item }: { id: string; item: ChecklistItem }) => {
      // As it is now: more can have been saved since, here or on another device,
      // or the form left.
      const list = await readSaved(queryClient, id);
      const shorter = withoutItem(list, item);
      if (shorter !== list) {
        await updateTask.mutateAsync({
          id,
          scope: "this",
          task: { description: shorter },
        });
      }
    },
    scope: { id: "take-off-saved-checklist" },
  });

  /**
   * Shows `next`, made from `description`. An item whose subtask failed can
   * have come back since that was drawn, and stays.
   */
  function showNext(next: string) {
    changeDescription((current) =>
      current === description ? next : withMovingItems(next)
    );
  }

  /**
   * A tick or a move on a saved task saves at once, as its Done circle does.
   * Over unsaved notes or items it waits for Save with them.
   */
  function arrangeChecklist(arranged: string) {
    if (task && asWritten(description) === asWritten(shownSaved)) {
      updateTask.mutate({
        id: task.id,
        scope: "this",
        task: { description: withMovingItems(arranged) },
      });
    }
    showNext(arranged);
  }

  /** `left` is the form's description without the item. */
  async function makeSubtask(item: ChecklistItem, left: string) {
    if (!task) {
      return;
    }
    const { id } = task;
    const taken = takenItem(withMovingItems(description), item);
    const wasSaved = withoutItem(saved, item) !== saved;
    setMovingItems((current) => [...current, { ...taken, isSubtaskIn: false }]);
    showNext(left);
    const error = await createTask
      .mutateAsync({
        failureMessage: null,
        parentTaskId: id,
        status: item.done ? "done" : "todo",
        title: item.text,
      })
      .then(
        () => null,
        (reason: Error) => reason
      );
    const stopMoving = () =>
      setMovingItems((current) => current.filter((each) => each.item !== item));
    if (error) {
      stopMoving();
      changeDescription((current) => withItem(current, taken));
      onSubtaskFailed(
        `Couldn't make “${item.text}” a subtask`,
        // One never saved is gone if the form was left without saving it.
        errorMessage(error) +
          (wasSaved ? "\n\nIt's still on the checklist." : "")
      );
      return;
    }
    setMovingItems((current) =>
      current.map((each) =>
        each.item === item ? { ...each, isSubtaskIn: true } : each
      )
    );
    // A failure has been shown, and leaves Save to try again.
    await takeOffSaved.mutateAsync({ id, item }).catch(() => undefined);
    stopMoving();
  }

  return { arrangeChecklist, makeSubtask, withMovingItems };
}
