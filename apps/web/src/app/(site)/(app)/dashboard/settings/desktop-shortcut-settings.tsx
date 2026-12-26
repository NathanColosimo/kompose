"use client";

import { DESKTOP_DEFAULT_SHORTCUT } from "@kompose/desktop";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { detectPlatform } from "@/app/(site)/(marketing)/download/platform";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { desktopBridge } from "@/lib/desktop";
import { pressedShortcut, shortcutLabel } from "./desktop-shortcut";
import { SettingsSection } from "./settings-section";

const shortcutKey = ["desktop-shortcut"] as const;

export function DesktopShortcutSettings() {
  const queryClient = useQueryClient();
  const platform = detectPlatform(
    navigator.userAgent,
    navigator.maxTouchPoints
  );
  const label = (accelerator: string) => shortcutLabel(accelerator, platform);
  // The modifiers held so far, while the next keys pressed are the new shortcut.
  const [held, setHeld] = useState<string | null>(null);
  const recording = held !== null;
  const { data: shortcut } = useQuery({
    networkMode: "always",
    queryFn: () => desktopBridge().readShortcut(),
    queryKey: shortcutKey,
    retry: false,
  });
  const change = useMutation({
    mutationFn: (accelerator: string) =>
      desktopBridge().changeShortcut(accelerator),
    networkMode: "always",
    onSuccess: (works, accelerator) => {
      if (works) {
        queryClient.setQueryData(shortcutKey, { accelerator, works });
      }
    },
  });

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!recording || event.key === "Tab") {
      return;
    }
    // The page's and the app menu's shortcuts wait while one is chosen.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setHeld(null);
      return;
    }
    const pressed = pressedShortcut(event, platform);
    if (pressed.accelerator) {
      setHeld(null);
      change.mutate(pressed.accelerator);
    } else {
      setHeld(pressed.held);
    }
  };

  let problem: string | null = null;
  if (change.data === false) {
    problem = `${label(change.variables)} is already used by your system or another app. Try other keys.`;
  } else if (change.isError) {
    problem =
      "The shortcut couldn't be changed. Restart Kompose and try again.";
  } else if (shortcut?.works === false) {
    problem =
      "This shortcut doesn't work now: your system or another app uses it. Choose other keys.";
  }

  return (
    <SettingsSection
      description={
        recording
          ? `Press the keys together, with ${platform === "mac" ? "⌘, ⌃ or ⌥" : `Ctrl, Alt or ${label("Super")}`}. Esc keeps the old ones.`
          : "Opens the command bar from anywhere on your computer."
      }
      title="Command bar shortcut"
    >
      <div className="flex flex-col gap-2 px-4 py-3">
        <div className="flex h-7 items-center gap-2">
          <div aria-live="polite" className="flex-1 text-sm">
            {recording ? (
              <span className="text-muted-foreground">
                {held ? `${label(held)}…` : "Press the new keys…"}
              </span>
            ) : (
              shortcut && (
                <Kbd className="text-foreground h-6 px-2 text-xs">
                  {label(shortcut.accelerator)}
                </Kbd>
              )
            )}
          </div>
          {shortcut &&
          !recording &&
          shortcut.accelerator !== DESKTOP_DEFAULT_SHORTCUT ? (
            <Button
              onClick={() => change.mutate(DESKTOP_DEFAULT_SHORTCUT)}
              variant="ghost"
            >
              Use {label(DESKTOP_DEFAULT_SHORTCUT)}
            </Button>
          ) : null}
          {/* One button for both, so it keeps the focus that hears the keys. */}
          <Button
            onBlur={() => setHeld(null)}
            onClick={() => {
              change.reset();
              setHeld(recording ? null : "");
            }}
            onKeyDown={handleKeyDown}
            onKeyUp={(event) => {
              if (recording) {
                setHeld(pressedShortcut(event, platform).held);
              }
            }}
            variant="outline"
          >
            {recording ? "Cancel" : "Change"}
          </Button>
        </div>
        {problem && !recording ? (
          <p className="text-destructive text-sm" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    </SettingsSection>
  );
}
