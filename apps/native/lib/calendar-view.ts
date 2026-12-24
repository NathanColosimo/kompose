import { getItem, setItemAsync } from "expo-secure-store";
import { atom, useAtom } from "jotai";
import { useState } from "react";
import { z } from "zod";

const viewSchema = z.object({
  /** Whether the day grid shows a week, in place of the chosen day count. */
  isWeek: z.boolean(),
  view: z.enum(["agenda", "days", "month"]),
});
type ShownView = z.infer<typeof viewSchema>;
export type CalendarView = ShownView["view"];

/** Read at once, not as the day count is: the first drawing is already right. */
function savedViewAtom(key: string, unchosen: ShownView) {
  const chosenAtom = atom<ShownView | null>(null);
  const shownAtom = atom(
    (get) => {
      const chosen = get(chosenAtom);
      if (chosen) {
        return chosen;
      }
      try {
        return viewSchema.parse(JSON.parse(getItem(key) ?? ""));
      } catch {
        return unchosen;
      }
    },
    (get, set, changed: Partial<ShownView>) => {
      const next = { ...get(shownAtom), ...changed };
      set(chosenAtom, next);
      setItemAsync(key, JSON.stringify(next)).catch(() => undefined);
    }
  );
  return shownAtom;
}

export const phoneViewAtom = savedViewAtom("calendar-view", {
  isWeek: false,
  view: "days",
});

/** The workspace's calendar has the room, so it starts on the week. */
export const workspaceViewAtom = savedViewAtom("calendar-view-workspace", {
  isWeek: true,
  view: "days",
});

export function useCalendarView(isWorkspace: boolean) {
  const [saved, saveView] = useAtom(
    isWorkspace ? workspaceViewAtom : phoneViewAtom
  );
  // A day opened from the week offers the way back to it, until another
  // day count is chosen. The week stays the saved view meanwhile.
  const [isFromWeek, setFromWeek] = useState(false);
  return {
    isFromWeek,
    isWeek: saved.isWeek && !isFromWeek,
    saveView,
    setFromWeek,
    view: saved.view,
  };
}
