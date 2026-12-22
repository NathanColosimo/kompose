"use client";

import type { Task } from "@kompose/api/routers/task/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import type { ChecklistItem, TakenItem } from "../checklist";
import { takenItem, withItem, withoutItem } from "../checklist";
import { errorMessage } from "../errors";
import { useTaskMutations } from "./use-tasks";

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
    (TakenItem & { wasSaved: boolean })[]
  >([]);
  const saved = task?.description ?? "";

  /**
   * A form's description as it is to be saved: with the items whose subtask
   * isn't in. One that was saved is done once it's off the saved list.
   */
  function withMovingItems(shown: string) {
    return movingItems
      .filter(
        ({ item, wasSaved }) =>
          !wasSaved || withoutItem(saved, item.text) !== saved
      )
      .reduceRight(withItem, shown);
  }

  /**
   * A tick or a move on a saved task saves at once, as its Done circle does.
   * Over unsaved notes or items it waits for Save with them.
   */
  function arrangeChecklist(arranged: string) {
    if (task && withMovingItems(description) === saved) {
      updateTask.mutate({
        id: task.id,
        scope: "this",
        task: { description: withMovingItems(arranged) },
      });
    }
    changeDescription(() => arranged);
  }

  /** `left` is the form's description without the item. */
  async function makeSubtask(item: ChecklistItem, left: string) {
    if (!task) {
      return;
    }
    const { id } = task;
    const moving = {
      ...takenItem(withMovingItems(description), item),
      wasSaved: withoutItem(saved, item.text) !== saved,
    };
    setMovingItems((current) => [...current, moving]);
    changeDescription(() => left);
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
      setMovingItems((current) => current.filter((each) => each !== moving));
    if (error) {
      stopMoving();
      changeDescription((current) => withItem(current, moving));
      onSubtaskFailed(
        `Couldn't make “${item.text}” a subtask`,
        // One never saved is gone if the form was left without saving it.
        errorMessage(error) +
          (moving.wasSaved ? "\n\nIt's still on the checklist." : "")
      );
      return;
    }
    // As it is now: more can have been saved since, or the form left.
    const list =
      queryClient
        .getQueryData<Task[]>(TASKS_QUERY_KEY)
        ?.find((each) => each.id === id)?.description ?? "";
    const shorter = withoutItem(list, item.text);
    if (shorter !== list) {
      // A failure has been shown, and leaves Save to try again.
      await updateTask
        .mutateAsync({ id, scope: "this", task: { description: shorter } })
        .catch(() => undefined);
    }
    stopMoving();
  }

  return { arrangeChecklist, makeSubtask, withMovingItems };
}
