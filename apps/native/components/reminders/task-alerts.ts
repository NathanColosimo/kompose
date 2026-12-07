import type { TaskAlert } from "@kompose/api/routers/task/contract";
import { TASK_ALERTS } from "@kompose/api/routers/task/contract";
import { alertLabel } from "@/components/reminders/event-alerts";

/**
 * A task's alert is its own (`task.alert`, saved with the task) or, when it
 * has none, the lead time in this phone's Settings. See
 * documents/mobile.md, "Reminders".
 */

/** "At start time" or "10 minutes before": a lead time in words. */
export function leadLabel(minutes: number): string {
  return minutes === 0 ? "At start time" : alertLabel(minutes, false);
}

/**
 * How many minutes before its start a task alerts, or null when its own
 * alert is "none".
 */
export function taskAlertMinutes(
  alert: TaskAlert | null,
  defaultMinutes: number
): number | null {
  if (alert === null) {
    return defaultMinutes;
  }
  return alert === "none" ? null : Number(alert);
}

/**
 * The task page's Alert menu: the default with what it is on this phone
 * (`defaultMinutes`, null when this phone doesn't remind), then the rest.
 */
export function taskAlertOptions(
  defaultMinutes: number | null
): { label: string; value: TaskAlert | "default" }[] {
  const byDefault =
    defaultMinutes === null ? "off" : leadLabel(defaultMinutes).toLowerCase();
  return [
    { label: `Default (${byDefault})`, value: "default" },
    ...TASK_ALERTS.map((alert) => ({
      label: alert === "none" ? "None" : leadLabel(Number(alert)),
      value: alert,
    })),
  ];
}
