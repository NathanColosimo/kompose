import { useQueryClient } from "@tanstack/react-query";
import { useAtom } from "jotai";
import { ChevronRight, TriangleAlert } from "lucide-react-native";
import React from "react";
import { Linking, Switch } from "react-native";
import { Temporal } from "temporal-polyfill";
import {
  animateFormLayout,
  FormChip,
  FormDrawer,
  FormMenu,
  FormSection,
  FormTimePicker,
} from "@/components/form/form";
import {
  requestNotificationPermission,
  useNotificationPermission,
} from "@/components/reminders/notification-permission";
import type { ReminderSettings } from "@/components/reminders/reminder-settings";
import {
  reminderSettingsAtom,
  TASK_LEAD_MINUTES,
} from "@/components/reminders/reminder-settings";
import { leadLabel } from "@/components/reminders/task-alerts";
import { SettingsPage, SettingsRow } from "@/components/settings/settings-list";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { formatPlainTime } from "@/lib/time-format";

const LEAD_OPTIONS = TASK_LEAD_MINUTES.map((minutes) => ({
  label: leadLabel(minutes),
  value: `${minutes}`,
}));

/** What iOS allows, in the row's words; empty until iOS has answered. */
const PERMISSION_VALUE = {
  denied: "Off",
  granted: "Allowed",
  undetermined: "Not asked yet",
};

const PERMISSION_NOTE = {
  denied:
    "Kompose can't notify you until notifications are allowed for it in iOS Settings.",
  granted: undefined,
  undetermined: "iOS asks the first time you turn a reminder on.",
};

export default function NotificationsScreen() {
  const queryClient = useQueryClient();
  const [settings, setSettings] = useAtom(reminderSettingsAtom);
  const permission = useNotificationPermission();
  const textColor = useColor("text");
  const backgroundColor = useColor("background");
  const dueAlertTime = Temporal.PlainTime.from(settings.dueAlertTime);
  const [isTimeOpen, setIsTimeOpen] = React.useState(false);

  function change(patch: Partial<ReminderSettings>) {
    setSettings(patch);
    // iOS is asked once, by the first switch turned on.
    if (
      permission === "undetermined" &&
      (patch.taskReminders || patch.dueAlerts || patch.eventAlerts)
    ) {
      requestNotificationPermission(queryClient);
    }
  }

  const toggle = (
    key: "dueAlerts" | "eventAlerts" | "taskReminders",
    accessibilityLabel: string
  ) => (
    <Switch
      accessibilityLabel={accessibilityLabel}
      onValueChange={(value) => {
        // The rows a switch brings or takes away.
        animateFormLayout();
        change({ [key]: value });
      }}
      thumbColor={settings[key] ? backgroundColor : undefined}
      trackColor={{ true: textColor }}
      value={settings[key]}
    />
  );

  return (
    <SettingsPage>
      <FormSection footer={permission && PERMISSION_NOTE[permission]}>
        <SettingsRow
          accessory={
            permission === "denied" ? (
              <Icon as={TriangleAlert} className="text-destructive" size={18} />
            ) : null
          }
          title="iOS notifications"
          value={permission && PERMISSION_VALUE[permission]}
        />
        {permission === "denied" ? (
          <SettingsRow
            accessory={
              <Icon
                as={ChevronRight}
                className="text-muted-foreground/60"
                size={20}
              />
            }
            onPress={() => Linking.openSettings()}
            title="Open iOS Settings"
          />
        ) : null}
      </FormSection>

      <FormSection
        footer="A task with a start time reminds you then, or when its own Alert says. A task that's due and not done is brought up once that morning, or at the time you choose."
        title="Tasks"
      >
        <SettingsRow
          action={toggle("taskReminders", "Task reminders")}
          title="Task reminders"
        />
        {settings.taskReminders ? (
          <SettingsRow
            action={
              <FormMenu
                accessibilityLabel="Remind me"
                onChange={(value) => change({ taskLeadMinutes: Number(value) })}
                options={LEAD_OPTIONS}
                value={`${settings.taskLeadMinutes}`}
              />
            }
            title="Remind me"
          />
        ) : null}
        <SettingsRow
          action={toggle("dueAlerts", "Due today")}
          title="Due today"
        />
        {settings.dueAlerts ? (
          <>
            <SettingsRow
              action={
                <FormChip
                  accessibilityLabel={`Tell me at, ${formatPlainTime(dueAlertTime)}`}
                  active={isTimeOpen}
                  onPress={() => {
                    animateFormLayout();
                    setIsTimeOpen((open) => !open);
                  }}
                >
                  {formatPlainTime(dueAlertTime)}
                </FormChip>
              }
              title="Tell me at"
            />
            <FormDrawer open={isTimeOpen}>
              <FormTimePicker
                onChange={(time) =>
                  change({
                    dueAlertTime: time.toString({ smallestUnit: "minute" }),
                  })
                }
                value={dueAlertTime}
              />
            </FormDrawer>
          </>
        ) : null}
      </FormSection>

      <FormSection
        footer="An event alerts when Google Calendar says it does: at its own alert, or at its calendar's default. Hidden calendars don't alert."
        title="Events"
      >
        <SettingsRow
          action={toggle("eventAlerts", "Event alerts")}
          title="Event alerts"
        />
      </FormSection>

      <Text className="text-muted-foreground px-4 text-[13px] leading-snug">
        Reminders are set while Kompose is open. A change made on another device
        reaches this phone the next time you open the app.
      </Text>
    </SettingsPage>
  );
}
