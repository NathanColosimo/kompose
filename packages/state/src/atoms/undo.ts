import { atom } from "jotai";
import { getStateConfig } from "../config";
import type { UndoNotice, UndoStep } from "../undo";
import { describeAction, undoFailure } from "../undo";
import { todayPlainDateAtom } from "./current-date";

type Step = UndoNotice & {
  changed?: UndoStep["changed"];
  id: string;
  /** Waits for ⌘Z, without a notice unless it moved something. */
  isQuiet?: boolean;
};

/**
 * What was done since the app was opened, the latest last. A save that can't be
 * taken back has no `undo`: without its step, ⌘Z would take back something
 * older and unrelated.
 */
const undoStepsAtom = atom<Step[]>([]);

/** Adds a step, or changes it, and shows it if it's the next to be undone. */
export const offerUndoStepAtom = atom(null, (get, set, step: Step) => {
  const steps = get(undoStepsAtom);
  const old = steps.find(({ id }) => id === step.id);
  set(
    undoStepsAtom,
    old
      ? steps.map((other) => (other === old ? step : other))
      : [...steps, step]
  );
  // One of an older step's saves can fail after something else was done.
  if ((step.isMove || !step.isQuiet) && (!old || old === steps.at(-1))) {
    getStateConfig(get).undoNotice?.show(step);
  }
});

/** For a step that's been undone, or that wasn't saved. */
export const withdrawUndoStepAtom = atom(null, (get, set, id: string) => {
  const steps = get(undoStepsAtom);
  const step = steps.find((each) => each.id === id);
  if (step) {
    set(
      undoStepsAtom,
      steps.filter((each) => each !== step)
    );
    getStateConfig(get).undoNotice?.hide(step);
  }
});

export interface ChangeUndoStep {
  change: (changed: UndoStep["changed"]) => UndoStep["changed"];
  /** Why its undo wasn't saved. */
  failure?: Error;
  id: string;
  isQuiet?: boolean;
  undo: (step: UndoNotice & UndoStep) => void;
}

/**
 * Changes what a step of tasks takes back, and says what that is. A step with
 * nothing left to take back is gone.
 */
export const changeUndoStepAtom = atom(
  null,
  (get, set, { change, failure, id, isQuiet, undo }: ChangeUndoStep) => {
    const old = get(undoStepsAtom).find((each) => each.id === id);
    const changed = change(old?.changed ?? []);
    if (changed.length === 0) {
      set(withdrawUndoStepAtom, id);
      return;
    }
    const step = {
      ...describeAction(changed, get(todayPlainDateAtom)),
      changed,
      id,
      undo: () => undo(step),
    };
    set(offerUndoStepAtom, {
      ...step,
      isQuiet,
      ...(failure && undoFailure(step, failure)),
    });
  }
);

/** For an add: undo deletes it, unless something changed in it since. */
export const offerUndoOfAddAtom = atom(
  null,
  (
    get,
    set,
    {
      id,
      isAsAdded,
      remove,
      title,
    }: {
      id: string;
      isAsAdded: () => boolean;
      remove: () => void;
      title: string | null | undefined;
    }
  ) => {
    const { notifyError, undoNotice } = getStateConfig(get);
    const name = `“${title || "(No title)"}”`;
    const message = `Added ${name}`;
    const undo = () => {
      set(withdrawUndoStepAtom, id);
      if (isAsAdded()) {
        undoNotice?.show({ message: `Undone: ${message}` });
        remove();
      } else {
        notifyError?.(
          new Error(`${name} has changed since, so it stays as it is.`)
        );
      }
    };
    set(offerUndoStepAtom, { id, isQuiet: true, message, undo });
  }
);

/**
 * Takes the latest step back, or says that it stays and makes way for older
 * ones. With `only`, that step or none.
 */
export const undoLastAtom = atom(null, (get, set, only?: string) => {
  const last = get(undoStepsAtom).at(-1);
  if (only && last?.id !== only) {
    return;
  }
  if (last?.undo) {
    last.undo();
  } else if (last) {
    set(withdrawUndoStepAtom, last.id);
    getStateConfig(get).undoNotice?.show(last);
  }
});
