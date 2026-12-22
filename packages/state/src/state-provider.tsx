"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useHydrateAtoms } from "jotai/utils";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactNode } from "react";
import type { StateConfig } from "./config";
import { stateConfigAtom } from "./config";
import type { SubscribeToResume } from "./hooks/use-today-tick";
import { useTodayTick } from "./hooks/use-today-tick";
import type { StorageAdapter } from "./storage";
import { setStorageAdapter } from "./storage";

interface StateProviderProps {
  /**
   * Whether a calendar left on today may go to the new today now, never in
   * front of somebody. Without it: once the app was suspended.
   */
  canMoveCalendar?: (wasSuspended: boolean) => boolean;
  children: ReactNode;
  config: StateConfig;
  storage: StorageAdapter;
  /** Platform-specific resume subscriber for immediate today/now refresh. */
  subscribeToResume?: SubscribeToResume;
}

/** Shared state hydrator for both web and native apps. */
export function StateProvider({
  canMoveCalendar,
  children,
  config,
  storage,
  subscribeToResume,
}: StateProviderProps) {
  // Ensure storage is available before any atom reads.
  setStorageAdapter(storage);

  // Share the same QueryClient between React Query and Jotai atoms.
  // Without this, atomWithQuery creates its own QueryClient and
  // queryClient.invalidateQueries / refetchQueries won't reach the atoms.
  const queryClient = useQueryClient();
  useHydrateAtoms([[stateConfigAtom, config]]);
  useHydrateAtoms([[queryClientAtom, queryClient]]);

  useTodayTick(subscribeToResume, canMoveCalendar);

  return <>{children}</>;
}
