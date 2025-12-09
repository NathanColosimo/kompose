import { useConnectedAgents } from "@kompose/state/hooks/use-connected-agents";
import type { PluginSection } from "@kompose/state/hooks/use-plugin-connections";
import { usePluginConnections } from "@kompose/state/hooks/use-plugin-connections";
import Constants from "expo-constants";
import { useAtomValue } from "jotai";
import { Bell, Bot, SunMoon } from "lucide-react-native";
import { Alert, Pressable, View } from "react-native";
import { FormItem, FormSection } from "@/components/form/form";
import { useNotificationPermission } from "@/components/reminders/notification-permission";
import { reminderSettingsAtom } from "@/components/reminders/reminder-settings";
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
import { authClient } from "@/lib/auth-client";
import { colorSchemeOptions, useColorScheme } from "@/lib/color-scheme-context";
import { queryClient } from "@/utils/orpc";

function confirmSignOut() {
  Alert.alert("Sign out of Kompose?", undefined, [
    { style: "cancel", text: "Cancel" },
    {
      onPress: async () => {
        await authClient.signOut();
        // Not clear(): that leaves the shared atoms holding the data they
        // last read, and the next sign-in would show it.
        queryClient.resetQueries();
      },
      style: "destructive",
      text: "Sign out",
    },
  ]);
}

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

function NotificationsLink() {
  const { dueAlerts, eventAlerts, taskReminders } =
    useAtomValue(reminderSettingsAtom);
  const tasks = taskReminders || dueAlerts;
  const permission = useNotificationPermission();
  // Not asked counts too: the choices outlive a reinstall, and iOS's answer
  // doesn't.
  const blocked =
    permission !== undefined &&
    permission !== "granted" &&
    (eventAlerts || tasks);

  let value = "Off";
  if (blocked) {
    value = "Not allowed";
  } else if (eventAlerts && tasks) {
    value = "Tasks, events";
  } else if (tasks) {
    value = "Tasks";
  } else if (eventAlerts) {
    value = "Events";
  }

  return (
    <SettingsLink
      href="/settings/notifications"
      leading={<Icon as={Bell} size={22} />}
      title="Notifications"
      value={value}
      warning={blocked}
    />
  );
}

export default function SettingsScreen() {
  const user = authClient.useSession().data?.user;
  const { userPreference } = useColorScheme();
  const { connectionsQuery, sections } = usePluginConnections(linkAccount);
  const agents = useConnectedAgents().agentsQuery.data;

  return (
    <SettingsPage isList>
      <TabTitle>Settings</TabTitle>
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
        <NotificationsLink />
      </FormSection>

      <FormSection
        footer={
          connectionsQuery.isError
            ? "Couldn't load your connections."
            : undefined
        }
        title="Connections"
      >
        {sections.map((section) => (
          <ConnectionLink
            key={section.plugin.id}
            loaded={connectionsQuery.data !== undefined}
            section={section}
          />
        ))}
      </FormSection>

      <FormSection>
        <SettingsLink
          href="/settings/agents"
          leading={<Icon as={Bot} size={22} />}
          title="AI agents"
          value={agents?.length === 0 ? "None" : agents?.length.toString()}
        />
      </FormSection>

      <View className="gap-3">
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
        <Text className="text-muted-foreground text-center text-[13px]">
          Kompose {Constants.expoConfig?.version}
        </Text>
      </View>
    </SettingsPage>
  );
}
