import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import { atom, useAtomValue } from "jotai";
import type { UndoNotice } from "./undo";

/** A write of a task that failed and can be sent again, with what was typed. */
export interface FailedSave {
  /**
   * For an edit: whether what it would write has changed since it failed.
   * Sending it again would undo that.
   */
  hasChanged?: (tasks: Task[]) => boolean;
  /** Has what was typed, which is nowhere else: it stays until dealt with. */
  holdsWords: boolean;
  /** For an edit: refused for what it would write, as it would be again. */
  isRefused?: boolean;
  notes?: string | null;
  /** "Couldn't save “Buy milk”" */
  title: string;
  /** Sends the same save again. */
  tryAgain: () => void;
}

export interface StateConfig {
  /** `failed` is set for one that can be sent again. */
  notifyError?: (error: Error, failed?: FailedSave) => void;
  orpc: AppRouterClient;
  /** One at a time: showing one replaces the last. */
  undoNotice?: {
    hide: (notice: UndoNotice) => void;
    show: (notice: UndoNotice) => void;
  };
}

export const stateConfigAtom = atom<StateConfig | null>(null);

export function getStateConfig(
  get: (atom: typeof stateConfigAtom) => StateConfig | null
) {
  const config = get(stateConfigAtom);
  if (!config) {
    throw new Error("State config is not configured.");
  }
  return config;
}

export function useStateConfig(): StateConfig {
  const config = useAtomValue(stateConfigAtom);
  if (!config) {
    throw new Error("State config is not configured.");
  }
  return config;
}
