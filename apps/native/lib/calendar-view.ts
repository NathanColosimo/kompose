import { createPersistedAtom } from "@kompose/state/storage";
import type { CalendarView } from "@/hooks/use-failed-days";

interface SavedView {
  /** Whether "days" shows a week, in place of the chosen day count. */
  isWeek: boolean;
  view: CalendarView;
}

/** The view last chosen on a phone's tabs. */
export const { valueAtom: phoneViewAtom } = createPersistedAtom<SavedView>(
  "calendar-view",
  { isWeek: false, view: "days" },
  "once"
);

/** In the workspace, which has the room for a week. */
export const {
  settledAtom: isWorkspaceViewReadAtom,
  valueAtom: workspaceViewAtom,
} = createPersistedAtom<SavedView>(
  "calendar-view-workspace",
  { isWeek: true, view: "days" },
  "once"
);
