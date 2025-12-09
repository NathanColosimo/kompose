import type { TaskAlert } from "@kompose/api/routers/task/contract";
import { useAtomValue } from "jotai";
import { FormMenu, FormRow } from "@/components/form/form";
import { useNotificationPermission } from "@/components/reminders/notification-permission";
import { reminderSettingsAtom } from "@/components/reminders/reminder-settings";
import { taskAlertOptions } from "@/components/reminders/task-alerts";

/** In minutes. Null when this phone doesn't remind of tasks. */
export function useDefaultTaskLead(): number | null {
  const { taskLeadMinutes, taskReminders } = useAtomValue(reminderSettingsAtom);
  const allowed = useNotificationPermission() === "granted";
  return taskReminders && allowed ? taskLeadMinutes : null;
}

export const TASK_ALERT_OFF_NOTE =
  "Task reminders are off on this phone. Turn them on in Settings → Notifications.";

export function TaskAlertRow({
  alert,
  defaultLead,
  onChange,
}: {
  alert: TaskAlert | null;
  defaultLead: number | null;
  onChange: (alert: TaskAlert | null) => void;
}) {
  return (
    <FormRow
      label="Alert"
      trailing={
        <FormMenu
          accessibilityLabel="Alert"
          onChange={(choice) => onChange(choice === "default" ? null : choice)}
          options={taskAlertOptions(defaultLead)}
          value={alert ?? "default"}
        />
      }
    />
  );
}
