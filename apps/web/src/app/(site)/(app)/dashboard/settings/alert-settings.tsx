"use client";

import { useAtom } from "jotai";
import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { isDesktopRuntime } from "@/lib/desktop";
import { alertPermission, areAlertsOnAtom, toldUpTo } from "@/state/alerts";
import { SettingsSection } from "./settings-section";

const details = {
  asking: "Your browser is asking whether Kompose may show notifications.",
  default: "Only while Kompose is open in a tab.",
  denied:
    "Your browser blocks notifications from Kompose. Allow them in its settings for this site first.",
  granted: "Only while Kompose is open in a tab.",
};

/** A Mac hides a closed window; elsewhere closing it quits. */
const desktopDetail = () =>
  navigator.userAgent.includes("Macintosh")
    ? "Also with the window closed, until you quit Kompose."
    : "Only while Kompose is open. Closing its window quits it.";

export function AlertSettings() {
  const [isOn, setIsOn] = useAtom(areAlertsOnAtom);
  const [permission, setPermission] = useState<keyof typeof details>(
    () => alertPermission() ?? "denied"
  );

  const change = async (next: boolean) => {
    if (next && !isDesktopRuntime()) {
      setPermission("asking");
      const answer = await Notification.requestPermission();
      setPermission(answer);
      if (answer !== "granted") {
        return;
      }
    }
    toldUpTo.save(Date.now());
    setIsOn(next);
  };

  return (
    <SettingsSection
      description="A notification when a task starts, and before events on the calendars you show, at their reminders in Google Calendar."
      title="Alerts"
    >
      <label className="flex items-center gap-3 px-4 py-3" htmlFor="alerts">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm">
            {isDesktopRuntime()
              ? "Alerts on this computer"
              : "Alerts in this browser"}
          </span>
          <span className="text-muted-foreground text-xs">
            {isDesktopRuntime() ? desktopDetail() : details[permission]}
          </span>
        </span>
        <Switch
          checked={isOn && permission === "granted"}
          disabled={permission === "denied"}
          id="alerts"
          onCheckedChange={change}
        />
      </label>
    </SettingsSection>
  );
}
