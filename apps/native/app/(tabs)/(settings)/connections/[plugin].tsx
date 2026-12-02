import type { PluginConnection } from "@kompose/api/routers/plugins/contract";
import type { Plugin } from "@kompose/plugins";
import {
  canLinkAccount,
  describeConnection,
  usePluginConnections,
} from "@kompose/state/hooks/use-plugin-connections";
import { useMutation } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { Plus, Smartphone } from "lucide-react-native";
import { Alert, View } from "react-native";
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

/** One linked account, or the phone, with Unlink and Reconnect. */
function ConnectionRow({
  connection,
  link,
  plugin,
  unlink,
}: Pick<Connections, "link" | "unlink"> & {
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
          icon={plugin.link === "device" ? Smartphone : undefined}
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
  const { connectionsQuery, link, refresh, sections, unlink } =
    usePluginConnections(linkAccount);
  const section = sections.find((each) => each.plugin.id === pluginId);
  // Only a link from outside the app can name a plugin that doesn't exist.
  if (!section) {
    return null;
  }
  const { connections, plugin } = section;
  const { requestAccess } = pluginSettings[plugin.id];
  const empty = connectionsQuery.data !== undefined && connections.length === 0;

  let emptyNote = "No account linked yet.";
  if (plugin.link === "device") {
    emptyNote = requestAccess
      ? "Not connected yet."
      : "Connect it in Kompose on your iPhone.";
  }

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
        {empty ? <SettingsRow title={emptyNote} tone="muted" /> : null}
        {connections.map((connection) => (
          <ConnectionRow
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
      </FormSection>
    </SettingsPage>
  );
}
