import { createPersistedAtom } from "@kompose/state/storage";

export const TASK_LEAD_MINUTES = [0, 5, 10, 15, 30] as const;

export interface ReminderSettings {
  eventAlerts: boolean;
  taskLeadMinutes: (typeof TASK_LEAD_MINUTES)[number];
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
