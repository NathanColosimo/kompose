import { createPersistedAtom } from "@kompose/state/storage";
import { z } from "zod";

const savedViewSchema = z.object({
  /** Whether "days" shows a week, in place of the chosen day count. */
  isWeek: z.boolean(),
  view: z.enum(["agenda", "days", "month"]),
});

type SavedView = z.infer<typeof savedViewSchema>;

const isSavedView = (value: unknown): value is SavedView =>
  savedViewSchema.safeParse(value).success;

/** The view last chosen on a phone's tabs. */
export const { valueAtom: phoneViewAtom } = createPersistedAtom<SavedView>(
  "calendar-view",
  { isWeek: false, view: "days" },
  "once",
  isSavedView
);

/** In the workspace, which has the room for a week. */
export const {
  settledAtom: isWorkspaceViewReadAtom,
  valueAtom: workspaceViewAtom,
} = createPersistedAtom<SavedView>(
  "calendar-view-workspace",
  { isWeek: true, view: "days" },
  "once",
  isSavedView
);
