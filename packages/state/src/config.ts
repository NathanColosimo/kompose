import type { AppRouterClient } from "@kompose/api/routers/index";
import { atom, useAtomValue } from "jotai";

export interface StateConfig {
  notifyError?: (error: Error) => void;
  orpc: AppRouterClient;
  /** Makes requests from now on use a new connection, where that's needed. */
  renewConnections?: () => void;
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
