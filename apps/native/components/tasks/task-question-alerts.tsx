import { taskQuestionAtom, useTasks } from "@kompose/state/hooks/use-tasks";
import { useStore } from "jotai";
import React from "react";
import { askTaskQuestion } from "@/lib/scope-alert";

/**
 * Asks what an update to a parent task waits on (`taskQuestionAtom`), such
 * as moving subtasks its new dates leave outside. Mounted once with the
 * app: the page or row that made the update may be gone by the answer.
 */
export function TaskQuestionAlerts() {
  const store = useStore();
  // Stable, unlike the mutation object.
  const {
    updateTask: { mutate: update },
  } = useTasks();
  React.useEffect(
    () =>
      store.sub(taskQuestionAtom, () => {
        const question = store.get(taskQuestionAtom);
        if (!question) {
          return;
        }
        store.set(taskQuestionAtom, null);
        askTaskQuestion(question, (flags) =>
          update({ ...question.update, ...flags })
        );
      }),
    [store, update]
  );
  return null;
}
