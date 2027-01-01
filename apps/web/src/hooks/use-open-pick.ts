import { useNavigate } from "@tanstack/react-router";
import { useSetAtom } from "jotai";
import { useCallback } from "react";
import type { CommandBarPick } from "@/state/command-bar";
import { openPickAtom } from "@/state/command-bar";
import { useRequestCreateEvent } from "./use-request-create-event";

/** Opens what was picked in the command bar or the desktop popup. */
export function useOpenPick() {
  const navigate = useNavigate();
  const openPick = useSetAtom(openPickAtom);
  const requestCreateEvent = useRequestCreateEvent();
  return useCallback(
    (pick: CommandBarPick) => {
      openPick(pick);
      if ("newEvent" in pick) {
        requestCreateEvent();
        return;
      }
      // The sidebar is there on every page; the calendar has its own.
      if ("event" in pick || pick.target === "calendar") {
        void navigate({ to: "/dashboard" });
      }
    },
    [navigate, openPick, requestCreateEvent]
  );
}
