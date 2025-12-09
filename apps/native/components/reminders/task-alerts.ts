import type { TaskAlert } from "@kompose/api/routers/task/contract";
import { TASK_ALERTS } from "@kompose/api/routers/task/contract";
import { alertLabel } from "@/components/reminders/event-alerts";

export function leadLabel(minutes: number): string {
  return minutes === 0 ? "At start time" : alertLabel(minutes, false);
}

/** Null when the task's own alert is "none". */
export function taskAlertMinutes(
  alert: TaskAlert | null,
  defaultMinutes: number
): number | null {
  if (alert === null) {
    return defaultMinutes;
  }
  return alert === "none" ? null : Number(alert);
}

/** `defaultMinutes` is null when this phone doesn't remind. */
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
