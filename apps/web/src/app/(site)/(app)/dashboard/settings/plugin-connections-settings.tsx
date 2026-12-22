"use client";

import { clientEnv } from "@kompose/env/client";
import type { OAuthPlugin, PluginId } from "@kompose/plugins";
import {
  canLinkAccount,
  describeConnection,
  usePluginConnections,
} from "@kompose/state/hooks/use-plugin-connections";
import type { LucideIcon } from "lucide-react";
import { Plus, Smartphone, Utensils } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient, extractAuthErrorMessage } from "@/lib/auth-client";
import { CronometerConnectDialog } from "./cronometer-connect-dialog";
import {
  SettingsEmpty,
  SettingsRow,
  SettingsRowSkeleton,
  SettingsSection,
} from "./settings-section";

/** Drawn for a plugin's connection, whose account has no picture. */
const PLUGIN_ICONS: Partial<Record<PluginId, LucideIcon>> = {
  "apple-health": Smartphone,
  cronometer: Utensils,
};

/** A section per plugin with its linked accounts. See documents/plugins.md. */
export function PluginConnectionsSettings({
  isDesktop,
}: {
  isDesktop: boolean;
}) {
  const {
    connectCronometer,
    connectionsQuery,
    link,
    refresh,
    sections,
    unlink,
  } = usePluginConnections(async (plugin) => {
    if (isDesktop) {
      window.open(`${clientEnv.NEXT_PUBLIC_WEB_URL}/dashboard/settings`);
      return;
    }
    // Redirects to the provider, which returns to this page.
    const callbackURL = `${window.location.origin}/dashboard/settings`;
    const result = await authClient.linkSocial({
      callbackURL,
      errorCallbackURL: callbackURL,
      provider: plugin.provider,
    });
    const authError = extractAuthErrorMessage(result);
    if (authError) {
      throw new Error(authError);
    }
  });

  useMountEffect(() => {
    // The desktop app links accounts in the system browser; refresh on return.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  });

  const linkPlugin = (plugin: OAuthPlugin) =>
    link.mutate(plugin, { onError: (error) => toast.error(error.message) });

  return sections.map((section) => {
    const { connections, plugin } = section;
    let linkLabel = isDesktop ? "Link in browser" : "Link account";
    if (link.isPending && link.variables.id === plugin.id) {
      linkLabel = "Linking…";
    }
    let sectionAction: ReactNode = null;
    if (canLinkAccount(section)) {
      sectionAction = (
        <Button
          disabled={link.isPending}
          onClick={() => linkPlugin(section.plugin)}
          variant="outline"
        >
          <Plus />
          {linkLabel}
          <span className="sr-only"> for {plugin.name}</span>
        </Button>
      );
    } else if (
      plugin.id === "cronometer" &&
      connectionsQuery.isSuccess &&
      connections.length === 0
    ) {
      sectionAction = (
        <CronometerConnectDialog
          connect={connectCronometer}
          trigger={
            <Button variant="outline">
              <Plus />
              Connect
              <span className="sr-only"> {plugin.name}</span>
            </Button>
          }
        />
      );
    }
    return (
      <SettingsSection
        action={sectionAction}
        description={plugin.description}
        key={plugin.id}
        title={plugin.name}
      >
        {connectionsQuery.isPending ? <SettingsRowSkeleton /> : null}
        {connectionsQuery.isError ? (
          <SettingsEmpty>Couldn't load linked accounts.</SettingsEmpty>
        ) : null}
        {connectionsQuery.isSuccess && connections.length === 0 ? (
          <SettingsEmpty>
            {plugin.link === "device"
              ? "Connect it in Kompose on your iPhone."
              : "No account linked."}
          </SettingsEmpty>
        ) : null}
        {connections.map((connection) => {
          const { detail, name } = describeConnection(plugin, connection);
          const label = connection.email || name;
          const needsReauth = connection.status === "needs-reauth";
          return (
            <SettingsRow
              action={
                <>
                  {plugin.link === "oauth" && needsReauth ? (
                    <Button
                      disabled={link.isPending}
                      onClick={() => linkPlugin(plugin)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Reconnect
                      <span className="sr-only"> {label}</span>
                    </Button>
                  ) : null}
                  {plugin.id === "cronometer" && needsReauth ? (
                    <CronometerConnectDialog
                      connect={connectCronometer}
                      email={connection.email}
                      trigger={
                        <Button size="sm" type="button" variant="outline">
                          Reconnect
                          <span className="sr-only"> {connection.email}</span>
                        </Button>
                      }
                    />
                  ) : null}
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        className="hover:bg-destructive/10 hover:text-destructive"
                        disabled={unlink.isPending || link.isPending}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        {unlink.isPending &&
                        unlink.variables.id === connection.id
                          ? "Unlinking…"
                          : "Unlink"}
                        <span className="sr-only"> {label}</span>
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Unlink {label}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Kompose stops syncing {plugin.name} from it.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() =>
                            unlink.mutate(connection, {
                              onError: (error) => toast.error(error.message),
                              onSuccess: () =>
                                toast.success(`${plugin.name} unlinked.`),
                            })
                          }
                        >
                          Unlink
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              }
              detail={detail || "Email unavailable"}
              icon={PLUGIN_ICONS[plugin.id]}
              image={connection.image}
              key={connection.id}
              name={name}
            />
          );
        })}
      </SettingsSection>
    );
  });
}
