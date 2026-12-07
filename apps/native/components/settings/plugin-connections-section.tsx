import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import type { Plugin, PluginId } from "@kompose/plugins";
import {
  canLinkAccount,
  describeConnection,
  usePluginConnections,
} from "@kompose/state/hooks/use-plugin-connections";
import { useMutation } from "@tanstack/react-query";
import { createURL } from "expo-linking";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import { Plus, Smartphone, Utensils } from "lucide-react-native";
import { Platform, Pressable, Alert as RNAlert, View } from "react-native";
import { z } from "zod";
import {
  RowAction,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-section";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import {
  appleHealthSyncProblemAtom,
  hasAppleHealth,
  requestAppleHealthAccess,
} from "@/lib/apple-health";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

/** Drawn for a plugin's connection, whose account has no picture. */
const PLUGIN_ICONS: Partial<Record<PluginId, LucideIcon>> = {
  "apple-health": Smartphone,
  cronometer: Utensils,
};

/** The row under a plugin's connections that adds one. */
function AddConnectionRow({
  disabled,
  label,
  onPress,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className="border-border active:bg-muted flex-row items-center gap-3 border-t px-4 py-3"
      disabled={disabled}
      onPress={onPress}
    >
      <View className="border-border size-8 items-center justify-center rounded-full border border-dashed">
        <Icon as={Plus} className="text-muted-foreground" size={15} />
      </View>
      <Text className="text-foreground text-sm">{label}</Text>
    </Pressable>
  );
}

/** Asks for HealthKit access, then connects the plugin. Nothing on Android. */
function ConnectAppleHealthRow({ onConnected }: { onConnected: () => void }) {
  // `useAppleHealthSync` then sends HealthKit's history to the new connection.
  const connect = useMutation({
    mutationFn: async () => {
      await requestAppleHealthAccess();
      await orpc.plugins.connect({ pluginId: "apple-health" });
    },
    onError: (error) =>
      RNAlert.alert("Couldn't connect Apple Health", error.message),
    onSuccess: onConnected,
  });
  if (!hasAppleHealth) {
    return null;
  }
  return (
    <AddConnectionRow
      disabled={connect.isPending}
      label={connect.isPending ? "Connecting…" : "Connect Apple Health"}
      onPress={() => connect.mutate()}
    />
  );
}

/** `Alert.prompt`, which asks for the Cronometer login, is iOS only. */
const canPromptForLogin = Platform.OS === "ios";
const SIGN_IN_NOTE =
  "Kompose signs in to Cronometer as you to read your diary. Your password is stored encrypted.";
/** What iOS hands a `login-password` prompt's button. */
const loginPromptSchema = z.object({ login: z.string(), password: z.string() });

type ConnectCronometer = ReturnType<
  typeof usePluginConnections
>["connectCronometer"];

const couldNotConnectCronometer = (error: Error) =>
  RNAlert.alert("Couldn't connect Cronometer", error.message);

/** Asks for the Cronometer email and password, and connects the plugin. */
function ConnectCronometerRow({ connect }: { connect: ConnectCronometer }) {
  if (!canPromptForLogin) {
    return null;
  }
  return (
    <AddConnectionRow
      disabled={connect.isPending}
      label={connect.isPending ? "Signing in…" : "Connect Cronometer"}
      onPress={() =>
        RNAlert.prompt(
          "Connect Cronometer",
          SIGN_IN_NOTE,
          [
            { style: "cancel", text: "Cancel" },
            {
              // The types say a string. For this kind of prompt iOS hands
              // over the two fields.
              onPress: (fields: unknown) => {
                const { login, password } = loginPromptSchema.parse(fields);
                connect.mutate(
                  { email: login, password },
                  { onError: couldNotConnectCronometer }
                );
              },
              text: "Connect",
            },
          ],
          "login-password"
        )
      }
    />
  );
}

/** Asks for the password of a connection that lost access, and reconnects it. */
function ReconnectCronometerAction({
  connect,
  connection: { email, status },
}: {
  connect: ConnectCronometer;
  connection: PluginConnection;
}) {
  if (status !== "needs-reauth" || !canPromptForLogin) {
    return null;
  }
  return (
    <RowAction
      accessibilityLabel={`Reconnect ${email}`}
      disabled={connect.isPending}
      label={connect.isPending ? "Signing in…" : "Reconnect"}
      onPress={() =>
        RNAlert.prompt(
          "Reconnect Cronometer",
          `Enter the Cronometer password for ${email}.`,
          [
            { style: "cancel", text: "Cancel" },
            {
              onPress: (password) =>
                connect.mutate(
                  { email, password: password ?? "" },
                  { onError: couldNotConnectCronometer }
                ),
              text: "Reconnect",
            },
          ],
          "secure-text"
        )
      }
    />
  );
}

/** What a plugin's section says while it has no connection. */
function emptyNote(plugin: Plugin): string {
  switch (plugin.link) {
    case "oauth":
      return "No account linked yet.";
    case "device":
      return hasAppleHealth
        ? "Not connected yet."
        : "Connect it in Kompose on your iPhone.";
    case "password":
      return canPromptForLogin
        ? "Not connected yet."
        : "Connect it in Kompose on the web.";
    default:
      return plugin satisfies never;
  }
}

/** A section per plugin with its linked accounts. See documents/plugins.md. */
export function PluginConnectionsSections() {
  const appleHealthProblem = useAtomValue(appleHealthSyncProblemAtom);
  const {
    connectCronometer,
    connectionsQuery,
    link,
    refresh,
    sections,
    unlink,
  } = usePluginConnections((plugin) =>
    // Resolves after the in-app browser closes.
    authClient.linkSocial({
      callbackURL: createURL("settings"),
      provider: plugin.provider,
    })
  );

  return sections.map((section) => {
    const { connections, plugin } = section;
    let linkLabel = `Link a ${plugin.name} account`;
    if (link.isPending && link.variables.id === plugin.id) {
      linkLabel = "Linking…";
    } else if (connections.length > 0) {
      linkLabel = `Link another ${plugin.name} account`;
    }

    return (
      <SettingsSection
        description={plugin.description}
        key={plugin.id}
        title={plugin.name}
      >
        {connectionsQuery.isPending ? (
          <SettingsNote first>Loading accounts…</SettingsNote>
        ) : null}
        {connectionsQuery.isError ? (
          <SettingsNote first>Couldn't load linked accounts.</SettingsNote>
        ) : null}
        {connectionsQuery.isSuccess && connections.length === 0 ? (
          <SettingsNote first>{emptyNote(plugin)}</SettingsNote>
        ) : null}
        {connections.map((connection, index) => {
          const { detail, name } = describeConnection(plugin, connection);
          const needsReauth = connection.status === "needs-reauth";
          return (
            <SettingsRow
              action={
                <View>
                  {plugin.link === "oauth" && needsReauth ? (
                    <RowAction
                      accessibilityLabel={`Reconnect ${connection.email || name}`}
                      disabled={link.isPending}
                      label="Reconnect"
                      onPress={() => link.mutate(plugin)}
                    />
                  ) : null}
                  {plugin.id === "cronometer" ? (
                    <ReconnectCronometerAction
                      connect={connectCronometer}
                      connection={connection}
                    />
                  ) : null}
                  <RowAction
                    accessibilityLabel={`Unlink ${connection.email || name}`}
                    disabled={unlink.isPending || link.isPending}
                    label={
                      unlink.isPending && unlink.variables.id === connection.id
                        ? "Unlinking…"
                        : "Unlink"
                    }
                    onPress={() =>
                      unlink.mutate(connection, {
                        onError: (error) =>
                          RNAlert.alert(
                            "Failed to unlink account",
                            error.message
                          ),
                      })
                    }
                  />
                </View>
              }
              detail={
                (plugin.id === "apple-health" && appleHealthProblem) || detail
              }
              first={index === 0 && !connectionsQuery.isError}
              icon={PLUGIN_ICONS[plugin.id]}
              image={connection.image}
              key={connection.id}
              name={name}
            />
          );
        })}
        {canLinkAccount(section) ? (
          <AddConnectionRow
            disabled={link.isPending}
            label={linkLabel}
            onPress={() => link.mutate(section.plugin)}
          />
        ) : null}
        {plugin.id === "apple-health" &&
        connectionsQuery.isSuccess &&
        connections.length === 0 ? (
          <ConnectAppleHealthRow onConnected={refresh} />
        ) : null}
        {plugin.id === "cronometer" &&
        connectionsQuery.isSuccess &&
        connections.length === 0 ? (
          <ConnectCronometerRow connect={connectCronometer} />
        ) : null}
      </SettingsSection>
    );
  });
}
