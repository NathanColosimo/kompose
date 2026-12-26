import { atom } from "jotai";
import { getStateConfig } from "../config";
import type { UndoNotice, UndoStep } from "../undo";
import { describeAction } from "../undo";
import { nowZonedDateTimeAtom } from "./current-date";

/** What was done since the app was opened and can be taken back, the latest last. */
const undoStepsAtom = atom<(UndoNotice & UndoStep)[]>([]);

/**
 * Changes what a step takes back, and says what that is if it's the next to be
 * undone. A step with nothing left to take back is gone.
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
    const changed = change(old?.changed ?? []);
    if (changed.length > 0) {
      const step = {
        ...describeAction(changed, get(nowZonedDateTimeAtom)),
        changed,
        id,
        undo: () => undo(step),
      };
      set(
        undoStepsAtom,
        old
          ? steps.map((other) => (other === old ? step : other))
          : [...steps, step]
      );
      // One of an older step's saves can fail after something else was done.
      if (!old || old === steps.at(-1)) {
        undoNotice?.show(step);
      }
    } else if (old) {
      set(
        undoStepsAtom,
        steps.filter((step) => step !== old)
      );
      undoNotice?.hide(old);
    }
  }
);

export const undoLastAtom = atom(null, (get) =>
  get(undoStepsAtom).at(-1)?.undo?.()
);
