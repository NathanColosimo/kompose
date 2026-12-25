import { atom } from "jotai";
import { getStateConfig } from "../config";
import type { UndoNotice, UndoStep } from "../undo";
import { describeAction } from "../undo";
import { todayPlainDateAtom } from "./current-date";

/** What was done since the app was opened and can be taken back, the latest last. */
const undoStepsAtom = atom<(UndoNotice & UndoStep)[]>([]);

/**
 * Changes what a step takes back, says what that is, and makes it the next to
 * be undone. A step with nothing left to take back is gone.
 */
export const changeUndoStepAtom = atom(
  null,
  (
    get,
    set,
    {
      change,
      id,
      undo,
    }: {
      change: (changed: UndoStep["changed"]) => UndoStep["changed"];
      id: string;
      undo: (step: UndoNotice & UndoStep) => void;
    }
  ) => {
    const { undoNotice } = getStateConfig(get);
    const steps = get(undoStepsAtom);
    const old = steps.find((step) => step.id === id);
    const others = steps.filter((step) => step !== old);
    const changed = change(old?.changed ?? []);
    const [on, ...subtasks] = changed;
    if (on) {
      const step = {
        ...describeAction([on, ...subtasks], get(todayPlainDateAtom)),
        changed,
        id,
        // Its notice can still be there, on its way out, for a second press.
        undo: () => {
          if (get(undoStepsAtom).includes(step)) {
            undo(step);
          }
        },
      };
      set(undoStepsAtom, [...others, step]);
      undoNotice?.show(step);
    } else if (old) {
      set(undoStepsAtom, others);
      undoNotice?.hide(old);
    }
  }
);

export const undoLastAtom = atom(null, (get) =>
  get(undoStepsAtom).at(-1)?.undo?.()
);
