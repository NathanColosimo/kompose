import type { AppRouterClient } from "@kompose/api/routers/index";
import { atom, useAtomValue } from "jotai";

export interface StateConfig {
  /** Says what was done, with a way to take it back if it has one. */
  notify?: (message: string, takeBack?: () => void) => void;
  /** `tryAgain` has what was typed, which is nowhere else by then. */
  notifyError?: (error: Error, tryAgain?: () => void) => void;
  orpc: AppRouterClient;
}

export const stateConfigAtom = atom<StateConfig | null>(null);

function requireConfig(config: StateConfig | null): StateConfig {
  if (!config) {
    throw new Error("State config is not configured.");
  }
  return config;
}

export function getStateConfig(
  get: (atom: typeof stateConfigAtom) => StateConfig | null
) {
  return requireConfig(get(stateConfigAtom));
}

export function useStateConfig(): StateConfig {
  return requireConfig(useAtomValue(stateConfigAtom));
}
