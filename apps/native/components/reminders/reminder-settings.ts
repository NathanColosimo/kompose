import { TASK_ALERTS } from "@kompose/api/routers/task/contract";
import { createPersistedAtom } from "@kompose/state/storage";

export const TASK_LEAD_MINUTES = TASK_ALERTS.flatMap((alert) =>
  alert === "none" ? [] : [Number(alert)]
);

export interface ReminderSettings {
  eventAlerts: boolean;
  /** For a task with no alert of its own; one of `TASK_LEAD_MINUTES`. */
  taskLeadMinutes: number;
  taskReminders: boolean;
}

/**
 * Which notifications this phone gives, saved on the phone. Both start off:
 * iOS is asked for permission the first time one is turned on.
 */
export const reminderSettingsAtom = createPersistedAtom<ReminderSettings>(
  "reminder-settings",
  { eventAlerts: false, taskLeadMinutes: 0, taskReminders: false }
);
