import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import type { Plugin, PluginId } from "@kompose/plugins";
import {
  canLinkAccount,
  describeConnection,
  usePluginConnections,
} from "@kompose/state/hooks/use-plugin-connections";
import { useMutation } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import { Plus, Smartphone, Utensils } from "lucide-react-native";
import { Alert, Platform, View } from "react-native";
import { z } from "zod";
import { FormSection } from "@/components/form/form";
import {
  linkAccount,
  pluginSettings,
} from "@/components/settings/plugin-settings";
import {
  Avatar,
  RowAction,
  SettingsPage,
  SettingsRow,
} from "@/components/settings/settings-list";
import { Icon } from "@/components/ui/icon";
import { orpc } from "@/utils/orpc";

type Connections = ReturnType<typeof usePluginConnections>;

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
    <SettingsRow
      disabled={disabled}
      leading={
        <View className="border-border size-9 items-center justify-center rounded-full border border-dashed">
          <Icon as={Plus} className="text-muted-foreground" size={18} />
        </View>
      }
      onPress={onPress}
      title={label}
    />
  );
}

/** Asks the phone for the plugin's data, then connects the plugin. */
function ConnectDeviceRow({
  onConnected,
  plugin,
  requestAccess,
}: {
  onConnected: () => void;
  plugin: Extract<Plugin, { link: "device" }>;
  requestAccess: () => Promise<void>;
}) {
  // The plugin's sync (`useAppleHealthSync`) then sends the phone's history
  // to the new connection.
  const connect = useMutation({
    mutationFn: async () => {
      await requestAccess();
      await orpc.plugins.connect({ pluginId: plugin.id });
    },
    onError: (error) =>
      Alert.alert(`Couldn't connect ${plugin.name}`, error.message),
    onSuccess: onConnected,
  });
  return (
    <AddConnectionRow
      disabled={connect.isPending}
      label={connect.isPending ? "Connecting…" : `Connect ${plugin.name}`}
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

const couldNotConnectCronometer = (error: Error) =>
  Alert.alert("Couldn't connect Cronometer", error.message);

/** Asks for the Cronometer email and password, and connects the plugin. */
function ConnectCronometerRow({
  connect,
}: {
  connect: Connections["connectCronometer"];
}) {
  return (
    <AddConnectionRow
      disabled={connect.isPending}
      label={connect.isPending ? "Signing in…" : "Connect Cronometer"}
      onPress={() =>
        Alert.prompt(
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
  connection: { email },
}: {
  connect: Connections["connectCronometer"];
  connection: PluginConnection;
}) {
  return (
    <RowAction
      accessibilityLabel={`Reconnect ${email}`}
      disabled={connect.isPending}
      label={connect.isPending ? "Signing in…" : "Reconnect"}
      onPress={() =>
        Alert.prompt(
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

/** What a plugin's page says while it has no connection. */
function emptyNote(plugin: Plugin): string {
  switch (plugin.link) {
    case "oauth":
      return "No account linked yet.";
    case "device":
      return pluginSettings[plugin.id].requestAccess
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

/** One linked account, or the phone, with Unlink and Reconnect. */
function ConnectionRow({
  connectCronometer,
  connection,
  link,
  plugin,
  unlink,
}: Pick<Connections, "connectCronometer" | "link" | "unlink"> & {
  connection: PluginConnection;
  plugin: Plugin;
}) {
  const syncProblem = useAtomValue(pluginSettings[plugin.id].syncProblemAtom);
  const { detail, name } = describeConnection(plugin, connection);
  const label = connection.email || name;

  const confirmUnlink = () => {
    Alert.alert(
      `Unlink ${label}?`,
      `Kompose stops syncing ${plugin.name} from it.`,
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () =>
            unlink.mutate(connection, {
              onError: (error) =>
                Alert.alert("Failed to unlink account", error.message),
            }),
          style: "destructive",
          text: "Unlink",
        },
      ]
    );
  };

  return (
    <SettingsRow
      action={
        <View>
          {plugin.link === "oauth" && connection.status === "needs-reauth" ? (
            <RowAction
              accessibilityLabel={`Reconnect ${label}`}
              disabled={link.isPending}
              label="Reconnect"
              onPress={() => link.mutate(plugin)}
            />
          ) : null}
          {plugin.id === "cronometer" &&
          connection.status === "needs-reauth" &&
          canPromptForLogin ? (
            <ReconnectCronometerAction
              connect={connectCronometer}
              connection={connection}
            />
          ) : null}
          <RowAction
            accessibilityLabel={`Unlink ${label}`}
            disabled={unlink.isPending || link.isPending}
            label={
              unlink.isPending && unlink.variables.id === connection.id
                ? "Unlinking…"
                : "Unlink"
            }
            onPress={confirmUnlink}
          />
        </View>
      }
      detail={syncProblem || detail}
      leading={
        <Avatar
          icon={PLUGIN_ICONS[plugin.id]}
          image={connection.image}
          name={name}
        />
      }
      title={name}
    />
  );
}

/** One plugin's linked accounts. See documents/plugins.md. */
export default function ConnectionScreen() {
  const { plugin: pluginId } = useLocalSearchParams<{ plugin: string }>();
  const {
    connectCronometer,
    connectionsQuery,
    link,
    refresh,
    sections,
    unlink,
  } = usePluginConnections(linkAccount);
  const section = sections.find((each) => each.plugin.id === pluginId);
  // Only a link from outside the app can name a plugin that doesn't exist.
  if (!section) {
    return null;
  }
  const { connections, plugin } = section;
  const { requestAccess } = pluginSettings[plugin.id];
  const empty = connectionsQuery.data !== undefined && connections.length === 0;

  let linkLabel = `Link a ${plugin.name} account`;
  if (link.isPending && link.variables.id === plugin.id) {
    linkLabel = "Linking…";
  } else if (connections.length > 0) {
    linkLabel = `Link another ${plugin.name} account`;
  }

  return (
    <SettingsPage>
      <Stack.Screen options={{ title: plugin.name }} />
      <FormSection footer={plugin.description}>
        {connectionsQuery.isPending ? (
          <SettingsRow title="Loading accounts…" tone="muted" />
        ) : null}
        {connectionsQuery.isError ? (
          <SettingsRow title="Couldn't load linked accounts." tone="muted" />
        ) : null}
        {empty ? <SettingsRow title={emptyNote(plugin)} tone="muted" /> : null}
        {connections.map((connection) => (
          <ConnectionRow
            connectCronometer={connectCronometer}
            connection={connection}
            key={connection.id}
            link={link}
            plugin={plugin}
            unlink={unlink}
          />
        ))}
        {canLinkAccount(section) ? (
          <AddConnectionRow
            disabled={link.isPending}
            label={linkLabel}
            onPress={() => link.mutate(section.plugin)}
          />
        ) : null}
        {plugin.link === "device" && requestAccess && empty ? (
          <ConnectDeviceRow
            onConnected={refresh}
            plugin={plugin}
            requestAccess={requestAccess}
          />
        ) : null}
        {plugin.id === "cronometer" && canPromptForLogin && empty ? (
          <ConnectCronometerRow connect={connectCronometer} />
        ) : null}
      </FormSection>
    </SettingsPage>
  );
}
