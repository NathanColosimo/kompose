"use client";

import type { Alert } from "@kompose/state/alerts";
import { alertNotices, startAlertClock } from "@kompose/state/alerts";
import {
  currentDateAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import { useAlerts, useCheckAlerts } from "@kompose/state/hooks/use-alerts";
import {
  createCommandBarItemOpenRequest,
  serializeCommandBarItemOpenRequest,
} from "@kompose/state/task-search-routing";
import { useAtomValue, useStore } from "jotai";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent } from "react";
import { Temporal } from "temporal-polyfill";
import { useIsLastUsedTab } from "@/hooks/use-is-last-used-tab";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { alertPermission, areAlertsOnAtom, toldUpTo } from "@/state/alerts";
import { applyCommandBarItemOpenRequestAtom } from "@/state/command-bar";

function openRequest({ itemKey, startsAt }: Alert, timeZone: string) {
  const date = Temporal.Instant.fromEpochMilliseconds(startsAt)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
  return createCommandBarItemOpenRequest({
    destination: { date, kind: "calendar" },
    itemKey,
  });
}

function RunningAlerts() {
  const alerts = useAlerts();
  const check = useCheckAlerts();
  const isLastUsed = useIsLastUsedTab();
  const timeZone = useAtomValue(timezoneAtom);
  const store = useStore();
  const { push } = useRouter();

  const open = (alert: Alert | null) => {
    window.focus();
    push("/dashboard");
    if (alert) {
      store.set(
        applyCommandBarItemOpenRequestAtom,
        openRequest(alert, timeZone)
      );
    } else {
      store.set(currentDateAtom, Temporal.Now.plainDateISO(timeZone));
    }
  };

  const tell = useEffectEvent(async (due: Alert[], giveBack: () => void) => {
    // Closed or reloaded during the check, this page can't tell them.
    window.addEventListener("pagehide", giveBack);
    const current = await check(due);
    window.removeEventListener("pagehide", giveBack);
    const now = Temporal.Now.zonedDateTimeISO(timeZone);
    for (const { alert, body, title } of alertNotices(current, now)) {
      if (isDesktopRuntime()) {
        const opens = alert
          ? serializeCommandBarItemOpenRequest(openRequest(alert, timeZone))
          : now.toPlainDate().toString();
        desktopBridge().showAlert({ body, opens, title });
        continue;
      }
      const notice = new Notification(title, { body, icon: "/favicon.ico" });
      notice.addEventListener("click", () => {
        notice.close();
        open(alert);
      });
    }
  });

  useEffect(() => {
    if (alerts && isLastUsed) {
      return startAlertClock({ alerts, tell, toldUpTo });
    }
  }, [alerts, isLastUsed]);
  return null;
}

/** Tells of tasks and events, where that is on. */
export function Alerts() {
  const isOn = useAtomValue(areAlertsOnAtom);
  // The browser's own settings can take the permission back.
  return isOn && alertPermission() === "granted" ? <RunningAlerts /> : null;
}
