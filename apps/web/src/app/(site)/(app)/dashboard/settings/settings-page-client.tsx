"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { desktopBridge, isDesktopRuntime } from "@/lib/desktop";
import { alertPermission } from "@/state/alerts";
import { AlertSettings } from "./alert-settings";
import { ConnectedAgentsSettings } from "./connected-agents-settings";
import { DesktopShortcutSettings } from "./desktop-shortcut-settings";
import { KeepRunningSettings } from "./keep-running-settings";
import { PluginConnectionsSettings } from "./plugin-connections-settings";
import { SourcePriorities } from "./source-priorities";

export default function SettingsPageClient() {
  const [isDesktop, setIsDesktop] = useState(false);
  const [canAlert, setCanAlert] = useState(false);

  useMountEffect(() => {
    setIsDesktop(isDesktopRuntime());
    setCanAlert(alertPermission() !== null);
  });

  // macOS keeps every app running. The page can be newer than the app around it.
  const canKeepRunning =
    isDesktop &&
    !navigator.userAgent.includes("Macintosh") &&
    "getKeepRunning" in desktopBridge();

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

          {canAlert ? <AlertSettings /> : null}
          {isDesktop ? <DesktopShortcutSettings /> : null}
          {canKeepRunning ? <KeepRunningSettings /> : null}
        </div>
      </div>
    </div>
  );
}
