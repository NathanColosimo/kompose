import {
  canLinkAccount,
  describeConnection,
  usePluginConnections,
} from "@kompose/state/hooks/use-plugin-connections";
import { createURL } from "expo-linking";
import { Plus } from "lucide-react-native";
import { Pressable, Alert as RNAlert, View } from "react-native";
import {
  RowAction,
  SettingsNote,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-section";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { authClient } from "@/lib/auth-client";

/** A section per plugin with its linked accounts. See documents/plugins.md. */
export function PluginConnectionsSections() {
  const { connectionsQuery, link, sections, unlink } = usePluginConnections(
    (plugin) =>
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
          <SettingsNote first>
            {plugin.link === "device"
              ? "Connect it in Kompose on your iPhone."
              : "No account linked yet."}
          </SettingsNote>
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
              detail={detail}
              first={index === 0 && !connectionsQuery.isError}
              image={connection.image}
              key={connection.id}
              name={name}
            />
          );
        })}
        {canLinkAccount(section) ? (
          <Pressable
            accessibilityRole="button"
            className="border-border active:bg-muted flex-row items-center gap-3 border-t px-4 py-3"
            disabled={link.isPending}
            onPress={() => link.mutate(section.plugin)}
          >
            <View className="border-border size-8 items-center justify-center rounded-full border border-dashed">
              <Icon as={Plus} className="text-muted-foreground" size={15} />
            </View>
            <Text className="text-foreground text-sm">{linkLabel}</Text>
          </Pressable>
        ) : null}
      </SettingsSection>
    );
  });
}
