import type { AppRouterClient } from "@kompose/api/routers/index";
import { atom, useAtomValue } from "jotai";

/** A save that failed after its editor closed, with what was typed in it. */
export interface FailedSave {
  notes?: string | null;
  /** "Couldn't save “Buy milk”" */
  title: string;
  /** Sends the same save again. */
  tryAgain: () => void;
}

export interface StateConfig {
  /** `failed` is set when the message has to keep words that were typed. */
  notifyError?: (error: Error, failed?: FailedSave) => void;
  orpc: AppRouterClient;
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
