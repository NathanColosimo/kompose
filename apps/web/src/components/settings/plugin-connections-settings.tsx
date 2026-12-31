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
import { Button } from "@/components/ui/button";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { authClient, extractAuthErrorMessage } from "@/lib/auth-client";
import { CronometerConnectDialog } from "./cronometer-connect-dialog";
import {
  RemoveButton,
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
    const callbackURL = `${window.location.origin}/dashboard/settings`;
    if (isDesktop) {
      window.open(callbackURL);
      return;
    }
    // Redirects to the provider, which returns to this page.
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
          const row = describeConnection(plugin, connection, { link, unlink });
          const { reconnect } = row;
          return (
            <SettingsRow
              action={
                <>
                  {reconnect ? (
                    <Button
                      disabled={link.isPending}
                      onClick={() => linkPlugin(reconnect)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Reconnect
                      <span className="sr-only"> {row.label}</span>
                    </Button>
                  ) : null}
                  {row.reconnectCronometer ? (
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
                  <RemoveButton
                    description={row.unlinkDescription}
                    disabled={row.unlinkDisabled}
                    label="Unlink"
                    name={row.label}
                    onConfirm={() =>
                      unlink.mutate(connection, {
                        onError: (error) => toast.error(error.message),
                        onSuccess: () =>
                          toast.success(`${plugin.name} unlinked.`),
                      })
                    }
                    pendingLabel={row.unlinkPendingLabel}
                  />
                </>
              }
              detail={row.detail || "Email unavailable"}
              icon={PLUGIN_ICONS[plugin.id]}
              image={connection.image}
              key={connection.id}
              name={row.name}
            />
          );
        })}
      </SettingsSection>
    );
  });
}
