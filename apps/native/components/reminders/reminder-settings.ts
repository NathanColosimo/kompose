import { createPersistedAtom } from "@kompose/state/storage";

/** How long before a task's start its reminder can come, in minutes. */
export const TASK_LEAD_MINUTES = [0, 5, 10, 15, 30] as const;

export interface ReminderSettings {
  /** Alert for events, when Google Calendar says each one does. */
  eventAlerts: boolean;
  taskLeadMinutes: (typeof TASK_LEAD_MINUTES)[number];
  /** Remind of a task that has a start time. */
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
