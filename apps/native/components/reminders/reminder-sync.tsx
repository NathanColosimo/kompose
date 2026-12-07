import { monthWindows, timezoneAtom } from "@kompose/state/atoms/current-date";
import {
  googleAccountsDataAtom,
  googleAccountsLoadedAtom,
  googleCalendarsDataAtom,
  googleCalendarsLoadingAtom,
  resolvedVisibleCalendarIdsAtom,
} from "@kompose/state/atoms/google-data";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { useGoogleEvents } from "@kompose/state/hooks/use-google-events";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useAtomValue, useSetAtom } from "jotai";
import React from "react";
import { AppState } from "react-native";
import { Temporal } from "temporal-polyfill";
import {
  refreshNotificationPermission,
  useNotificationPermission,
} from "@/components/reminders/notification-permission";
import type {
  NotificationTarget,
  PlannedNotification,
} from "@/components/reminders/planned-notifications";
import {
  notificationChanges,
  notificationTargetSchema,
  PLAN_DAYS,
  plannedNotifications,
} from "@/components/reminders/planned-notifications";
import { reminderSettingsAtom } from "@/components/reminders/reminder-settings";
import { isEditorOpen } from "@/components/tasks/open-editor";
import { draftFromEvent, eventEditorDraftAtom } from "@/hooks/use-event-editor";
import { orpc } from "@/utils/orpc";

const COMPLETE_ACTION = "complete";
const LATER_ACTION = "later";

// A reminder shows as a banner while the app is open, too.
Notifications.setNotificationHandler({
  handleNotification: () =>
    Promise.resolve({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
});

// The buttons under a notification when it is held or pulled down, by
// what it is about (a target's `kind`); the other kinds have none. Neither
// button opens the app: each is a write the app makes when iOS hands it
// the tap.
const COMPLETE_BUTTON = {
  buttonTitle: "Complete",
  identifier: COMPLETE_ACTION,
  options: { opensAppToForeground: false },
};
Notifications.setNotificationCategoryAsync("task", [
  COMPLETE_BUTTON,
  {
    buttonTitle: "In 1 hour",
    identifier: LATER_ACTION,
    options: { opensAppToForeground: false },
  },
]);
Notifications.setNotificationCategoryAsync("due", [COMPLETE_BUTTON]);

/** Makes iOS's pending notifications the planned ones. */
async function schedule(planned: PlannedNotification[]) {
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  const changes = notificationChanges(
    planned,
    pending.map(({ content, identifier }) => ({
      body: content.body,
      fireAt: content.data?.fireAt,
      id: identifier,
      title: content.title,
    }))
  );
  await Promise.all(
    changes.cancel.map((id) =>
      Notifications.cancelScheduledNotificationAsync(id)
    )
  );
  await Promise.all(
    changes.schedule
      // iOS refuses a time that has passed, as one can while the app is open.
      .filter(({ fireAt }) => fireAt > Date.now())
      .map(({ body, fireAt, id, target, title }) =>
        Notifications.scheduleNotificationAsync({
          content: {
            body,
            categoryIdentifier: target.kind,
            data: { ...target, fireAt },
            sound: true,
            title,
          },
          identifier: id,
          trigger: {
            date: fireAt,
            type: Notifications.SchedulableTriggerInputTypes.DATE,
          },
        })
      )
  );
}

let scheduling: Promise<void> = Promise.resolve();

/**
 * One plan at a time, in order. Two at once would each read the pending
 * notifications before the other had changed them, and the earlier plan's
 * could be left pending: a reminder for a task completed a moment later.
 */
function scheduleInTurn(planned: PlannedNotification[]) {
  scheduling = scheduling
    .then(() => schedule(planned))
    .catch((error) => console.warn("Couldn't schedule notifications", error));
}

const NO_CALENDARS: CalendarIdentifier[] = [];

/**
 * Keeps iOS's pending local notifications in step with the tasks, the
 * events and Settings, and answers a tap on one. It draws nothing. Mounted
 * once, while signed in. See documents/mobile.md, "Reminders".
 */
export function ReminderSync() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const settings = useAtomValue(reminderSettingsAtom);
  const permission = useNotificationPermission();
  const allowed = permission === "granted";
  const timeZone = useAtomValue(timezoneAtom);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);

  // When the app last came to the front or a notification last showed: the
  // plan is of what comes after.
  const [now, setNow] = React.useState(() => Temporal.Now.instant());

  const { tasksQuery, updateTask } = useTasks();
  const tasks = tasksQuery.data;

  const accounts = useAtomValue(googleAccountsDataAtom);
  const accountsLoaded = useAtomValue(googleAccountsLoadedAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const calendarsLoading = useAtomValue(googleCalendarsLoadingAtom);
  const shownCalendars = useAtomValue(resolvedVisibleCalendarIdsAtom);
  const wantsEvents = allowed && settings.eventAlerts;
  const today = Temporal.Now.plainDateISO(timeZone).toString();
  // The months the planned weeks touch, read by the calendar's own queries.
  const windows = React.useMemo(() => {
    const start = Temporal.PlainDate.from(today);
    return monthWindows(start, start.add({ days: PLAN_DAYS }), timeZone);
  }, [today, timeZone]);
  const events = useGoogleEvents({
    visibleCalendars: wantsEvents ? shownCalendars : NO_CALENDARS,
    windows,
  });
  // Every account's calendars and every calendar's events have been read.
  // Until then nothing is cancelled: a launch with no network would
  // otherwise drop every alert the phone had.
  const eventsRead =
    accountsLoaded &&
    !calendarsLoading &&
    accounts.every(({ accountId }) =>
      calendars.some((calendar) => calendar.accountId === accountId)
    ) &&
    events.isComplete;

  React.useEffect(() => {
    // Nothing is cancelled before iOS has said whether the app may notify.
    if (!(permission && tasks && (eventsRead || !wantsEvents))) {
      return;
    }
    scheduleInTurn(
      allowed
        ? plannedNotifications({
            calendars,
            events: events.events,
            now,
            settings,
            tasks,
            timeZone,
          })
        : []
    );
  }, [
    allowed,
    calendars,
    events.events,
    eventsRead,
    now,
    permission,
    settings,
    tasks,
    timeZone,
    wantsEvents,
  ]);

  /** A task's page opens over the tab that is showing; both show tasks. */
  function open(target: NotificationTarget) {
    // As a link does, a tap leaves an editor that is open alone.
    if (isEditorOpen()) {
      return;
    }
    // No list shows what is due today, so several due tasks open the app
    // where it was.
    if (target.kind === "dueList") {
      return;
    }
    if (target.kind === "task" || target.kind === "due") {
      router.push(`/task/${target.taskId}`);
      return;
    }
    const { accountId, calendarId, date, eventId } = target;
    router.navigate({ params: { date }, pathname: "/calendar" });
    orpc.googleCal.events
      .get({ accountId, calendarId, eventId })
      .then((event) => {
        if (isEditorOpen()) {
          return;
        }
        setEventEditorDraft(
          draftFromEvent({ accountId, calendarId, event }, timeZone)
        );
        router.push("/event");
      })
      // Deleted since, or no network: the calendar is on the event's day.
      .catch(() => undefined);
  }

  function respond({
    actionIdentifier,
    notification,
  }: Notifications.NotificationResponse) {
    // Read once: the last tap stays with iOS, and would be answered again
    // the next time this mounts.
    Notifications.clearLastNotificationResponse();
    const target = notificationTargetSchema.safeParse(
      notification.request.content.data
    ).data;
    if (!target) {
      return;
    }
    if (
      (target.kind === "task" || target.kind === "due") &&
      actionIdentifier === COMPLETE_ACTION
    ) {
      updateTask.mutate({
        id: target.taskId,
        scope: "this",
        task: { status: "done" },
      });
      return;
    }
    if (target.kind === "task" && actionIdentifier === LATER_ACTION) {
      // An hour after its start, or after now when that has passed.
      const start = Temporal.Instant.fromEpochMilliseconds(
        Math.max(target.startsAt, Date.now())
      )
        .toZonedDateTimeISO(timeZone)
        .add({ hours: 1 })
        .round("minute");
      updateTask.mutate({
        id: target.taskId,
        scope: "this",
        task: {
          startDate: start.toPlainDate(),
          startTime: start.toPlainTime(),
        },
      });
      return;
    }
    open(target);
  }
  const onResponse = React.useEffectEvent(respond);

  React.useEffect(() => {
    // The tap that launched the app came before anything could listen.
    const launchedBy = Notifications.getLastNotificationResponse();
    if (launchedBy) {
      onResponse(launchedBy);
    }
    const responses =
      Notifications.addNotificationResponseReceivedListener(onResponse);
    // One has shown while the app is open, so iOS has room for the next.
    const shown = Notifications.addNotificationReceivedListener(() =>
      setNow(Temporal.Now.instant())
    );
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        setNow(Temporal.Now.instant());
        // iOS Settings may have changed it meanwhile.
        refreshNotificationPermission(queryClient);
      }
    });
    return () => {
      responses.remove();
      shown.remove();
      appState.remove();
      // Signed out: this account's reminders go with it.
      scheduleInTurn([]);
    };
  }, [queryClient]);

  return null;
}
