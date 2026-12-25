"use client";

import { useDndContext } from "@dnd-kit/core";
import { useSetAtom } from "jotai";
import { ArrowLeft, Keyboard } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { hotkeyOptions } from "@/components/hotkeys/calendar-hotkeys";
import { shortcutsOpenAtom } from "@/components/hotkeys/shortcuts-dialog";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { isDesktopRuntime } from "@/lib/desktop";
import { ConnectedAgentsSettings } from "./connected-agents-settings";
import { DesktopShortcutSettings } from "./desktop-shortcut-settings";
import { PluginConnectionsSettings } from "./plugin-connections-settings";
import { SourcePriorities } from "./source-priorities";

export default function SettingsPageClient() {
  const [isDesktop, setIsDesktop] = useState(false);
  const setShortcutsOpen = useSetAtom(shortcutsOpenAtom);
  const { push } = useRouter();

  // While a task is dragged, Escape only puts it back.
  const { active } = useDndContext();
  useHotkeys("escape", () => push("/dashboard"), {
    ...hotkeyOptions,
    enabled: !active,
  });

  useMountEffect(() => {
    setIsDesktop(isDesktopRuntime());
  });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <Button
          asChild
          className="text-muted-foreground"
          size="icon-lg"
          variant="ghost"
        >
          <Link aria-label="Back to calendar" href="/dashboard">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="text-base font-medium">Settings</h1>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-2xl flex-col gap-10 px-6 py-8">
          {isDesktop ? (
            <p className="bg-card text-muted-foreground rounded-lg border px-4 py-3 text-sm">
              Accounts link in your browser. Sign in there with this Kompose
              account, then come back here.
            </p>
          ) : null}

          <PluginConnectionsSettings isDesktop={isDesktop} />
          <SourcePriorities />

          <ConnectedAgentsSettings />

          {isDesktop ? <DesktopShortcutSettings /> : null}

          <Button
            className="self-start"
            onClick={() => setShortcutsOpen(true)}
            variant="outline"
          >
            <Keyboard />
            Keyboard shortcuts
          </Button>
        </div>
      </div>
    </div>
  );
}
