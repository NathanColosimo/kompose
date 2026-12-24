import { useConnectedAgents } from "@kompose/state/hooks/use-connected-agents";
import type { PluginSection } from "@kompose/state/hooks/use-plugin-connections";
import { usePluginConnections } from "@kompose/state/hooks/use-plugin-connections";
import { useSourcePriorities } from "@kompose/state/hooks/use-source-priorities";
import { sourceHelp } from "@kompose/state/source-priorities";
import { Stack } from "expo-router/stack";
import { useAtomValue } from "jotai";
import { Bot, SunMoon } from "lucide-react-native";
import { Pressable } from "react-native";
import { FormItem, FormSection } from "@/components/form/form";
import {
  linkAccount,
  pluginSettings,
} from "@/components/settings/plugin-settings";
import {
  Avatar,
  SettingsLink,
  SettingsPage,
  SettingsRow,
} from "@/components/settings/settings-list";
import { TabTitle } from "@/components/tab-title";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useWorkspacePane } from "@/components/workspace/workspace";
import { Alert } from "@/lib/alert";
import { authClient } from "@/lib/auth-client";
import { colorSchemeOptions, useColorScheme } from "@/lib/color-scheme-context";
import { BAR_BUTTON_FONT } from "@/lib/stack-options";

function confirmSignOut() {
  Alert.alert("Sign out of Kompose?", undefined, [
    { style: "cancel", text: "Cancel" },
    {
      onPress: async () => {
        // Expo signs out locally before the server answers.
        const result = await authClient.signOut().catch(() => null);
        if (!result || result.error) {
          Alert.alert("Couldn't confirm sign-out with Kompose.");
        }
      },
      style: "destructive",
      text: "Sign out",
    },
  ]);
}

/** A phone that can't feed a plugin lists it only once another has connected it. */
const isUsableHere = ({ connections, plugin }: PluginSection) =>
  connections.length > 0 ||
  plugin.link !== "device" ||
  pluginSettings[plugin.id].requestAccess !== null;

function ConnectionLink({
  loaded,
  section: { connections, plugin },
}: {
  loaded: boolean;
  section: PluginSection;
}) {
  const { icon, syncProblemAtom } = pluginSettings[plugin.id];
  const syncProblem = useAtomValue(syncProblemAtom);
  const connected = connections.length > 0;
  const needsReauth = connections.some(
    (connection) => connection.status === "needs-reauth"
  );

  let value = "";
  if (needsReauth) {
    value = "Reconnect";
  } else if (connected && syncProblem) {
    value = "Not syncing";
  } else if (connected && plugin.link === "oauth" && plugin.multipleAccounts) {
    value =
      connections.length === 1 ? "1 account" : `${connections.length} accounts`;
  } else if (connected) {
    value = "Connected";
  } else if (loaded) {
    value = "Not connected";
  }

  return (
    <SettingsLink
      href={`/settings/connections/${plugin.id}`}
      leading={<Icon as={icon} size={22} />}
      title={plugin.name}
      value={value}
      warning={needsReauth || (connected && syncProblem !== null)}
    />
  );
}

function MetricSources() {
  const query = useSourcePriorities();
  if (query.data?.length === 0 && !query.isError) {
    return null;
  }
  return (
    <FormSection footer={sourceHelp} title="Metric sources">
      {query.isPending ? (
        <SettingsRow title="Loading sources…" tone="muted" />
      ) : null}
      {query.isError ? (
        <SettingsRow
          onPress={() => query.refetch()}
          title="Couldn't load sources. Tap to retry."
        />
      ) : null}
      {query.data?.map((scope) => (
        <SettingsLink
          detail={scope.summary}
          href={{
            pathname: "/settings/sources/[scope]",
            params: { scope: scope.id },
          }}
          key={scope.id}
          title={scope.title}
        />
      ))}
    </FormSection>
  );
}

export default function SettingsScreen() {
  const user = authClient.useSession().data?.user;
  const { userPreference } = useColorScheme();
  const { connectionsQuery, sections } = usePluginConnections(linkAccount);
  const agents = useConnectedAgents().agentsQuery.data;
  // In the workspace Settings is a card over the calendar, closed by Done.
  const pane = useWorkspacePane();

  return (
    <SettingsPage isList>
      <TabTitle buttons={pane ? 1 : undefined}>Settings</TabTitle>
      {pane ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            onPress={pane.closeCard}
            style={BAR_BUTTON_FONT}
          >
            Done
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}
      {user ? (
        <FormSection>
          <SettingsRow
            detail={user.email}
            leading={<Avatar image={user.image} name={user.name} size={48} />}
            title={user.name}
          />
        </FormSection>
      ) : null}

      <FormSection>
        <SettingsLink
          href="/settings/appearance"
          leading={<Icon as={SunMoon} size={22} />}
          title="Appearance"
          value={
            colorSchemeOptions.find(({ value }) => value === userPreference)
              ?.label
          }
        />
      </FormSection>

      <FormSection
        footer={
          connectionsQuery.isError
            ? "Couldn't load your connections."
            : undefined
        }
        title="Connections"
      >
        {sections.filter(isUsableHere).map((section) => (
          <ConnectionLink
            key={section.plugin.id}
            loaded={connectionsQuery.data !== undefined}
            section={section}
          />
        ))}
      </FormSection>

      <MetricSources />

      <FormSection>
        <SettingsLink
          href="/settings/agents"
          leading={<Icon as={Bot} size={22} />}
          title="AI agents"
          value={agents?.length === 0 ? "None" : agents?.length.toString()}
        />
      </FormSection>

      <FormSection>
        <FormItem>
          <Pressable
            accessibilityRole="button"
            className="min-h-[52px] items-center justify-center active:opacity-60"
            onPress={confirmSignOut}
          >
            <Text className="text-destructive text-[17px]">Sign out</Text>
          </Pressable>
        </FormItem>
      </FormSection>
    </SettingsPage>
  );
}
