import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { ConnectedAgentsSettings } from "@/components/settings/connected-agents-settings";
import { DesktopShortcutSettings } from "@/components/settings/desktop-shortcut-settings";
import { PluginConnectionsSettings } from "@/components/settings/plugin-connections-settings";
import { SourcePriorities } from "@/components/settings/source-priorities";
import { Button } from "@/components/ui/button";
import { isDesktopRuntime } from "@/lib/desktop";

export const Route = createFileRoute("/_app/dashboard/settings")({
  component: SettingsPage,
  head: () => ({
    meta: [
      { title: "Settings - Kompose" },
      {
        content: "Manage your Kompose account and connected integrations.",
        name: "description",
      },
    ],
  }),
});

function SettingsPage() {
  const isDesktop = isDesktopRuntime();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header
        className="flex h-12 shrink-0 items-center gap-1 border-b px-3"
        data-desktop-drag-region
      >
        <Button
          asChild
          className="text-muted-foreground"
          size="icon-lg"
          variant="ghost"
        >
          <Link aria-label="Back to calendar" to="/dashboard">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="text-base font-medium">Settings</h1>
      </header>

      {/* Relative, or its screen-reader-only controls stretch the page too. */}
      <div className="relative min-h-0 flex-1 overflow-y-auto">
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
        </div>
      </div>
    </div>
  );
}
