import { TASK_ALERTS } from "@kompose/api/routers/task/contract";
import { createPersistedAtom } from "@kompose/state/storage";
import { atom } from "jotai";

export const TASK_LEAD_MINUTES = TASK_ALERTS.flatMap((alert) =>
  alert === "none" ? [] : [Number(alert)]
);

export interface ReminderSettings {
  dueAlerts: boolean;
  /** The time of day a task due that day is told of, as "09:00". */
  dueAlertTime: string;
  eventAlerts: boolean;
  /** For a task with no alert of its own; one of `TASK_LEAD_MINUTES`. */
  taskLeadMinutes: number;
  taskReminders: boolean;
}

const DEFAULTS: ReminderSettings = {
  dueAlertTime: "09:00",
  dueAlerts: false,
  eventAlerts: false,
  taskLeadMinutes: 0,
  taskReminders: false,
};

/** What has been changed from `DEFAULTS` on this phone. */
const changedAtom = createPersistedAtom<Partial<ReminderSettings>>(
  "reminder-settings",
  {}
);

export const reminderSettingsAtom = atom(
  (get) => ({ ...DEFAULTS, ...get(changedAtom) }),
  (_get, set, patch: Partial<ReminderSettings>) =>
    set(changedAtom, (changed) => ({ ...changed, ...patch }))
);
