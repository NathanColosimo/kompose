import type { TaskAlert } from "@kompose/api/routers/task/contract";
import { useAtomValue } from "jotai";
import { FormMenu, FormRow } from "@/components/form/form";
import { useNotificationPermission } from "@/components/reminders/notification-permission";
import { reminderSettingsAtom } from "@/components/reminders/reminder-settings";
import { taskAlertOptions } from "@/components/reminders/task-alerts";

/**
 * How long before its start this phone reminds of a task that has no alert
 * of its own, in minutes. Null when this phone doesn't remind of tasks: the
 * switch in Settings is off, or iOS doesn't allow notifications.
 */
export function useDefaultTaskLead(): number | null {
  const { taskLeadMinutes, taskReminders } = useAtomValue(reminderSettingsAtom);
  const allowed = useNotificationPermission() === "granted";
  return taskReminders && allowed ? taskLeadMinutes : null;
}

/** Under the schedule, when a task has an alert this phone won't give. */
export const TASK_ALERT_OFF_NOTE =
  "Task reminders are off on this phone. Turn them on in Settings → Notifications.";

/**
 * The task page's Alert row: when the task reminds, for a task with a start
 * time. The choice is saved with the task, so every phone reminds the same
 * way. See documents/mobile-task-editor.md.
 */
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
