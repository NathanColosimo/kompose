import {
  AGENT_COPY,
  useConnectedAgents,
} from "@kompose/state/hooks/use-connected-agents";
import { Alert, View } from "react-native";
import { FormSection } from "@/components/form/form";
import {
  Avatar,
  RowAction,
  SettingsPage,
  SettingsRow,
} from "@/components/settings/settings-list";
import { Text } from "@/components/ui/text";
import { env } from "@/lib/env";

const MCP_URL = `${env.EXPO_PUBLIC_SERVER_URL}/api/mcp`;

export default function AgentsScreen() {
  const { agents, agentsQuery, revokeAgent } = useConnectedAgents();

  const confirmRevoke = (clientId: string, name: string) => {
    Alert.alert(`Remove ${name}?`, AGENT_COPY.remove, [
      { style: "cancel", text: "Cancel" },
      {
        onPress: () =>
          revokeAgent.mutate(clientId, {
            onError: () =>
              Alert.alert("Failed to remove agent", "Please try again."),
          }),
        style: "destructive",
        text: "Remove",
      },
    ]);
  };

  return (
    <SettingsPage>
      <FormSection footer={AGENT_COPY.connector} title="Connector URL">
        <View className="min-h-[52px] justify-center px-4 py-3">
          <Text className="font-mono text-[15px]" selectable>
            {MCP_URL}
          </Text>
        </View>
      </FormSection>

      <FormSection title="Connected apps">
        {agentsQuery.isPending ? (
          <SettingsRow title="Loading apps…" tone="muted" />
        ) : null}
        {agentsQuery.isError ? (
          <SettingsRow title="Couldn't load connected apps." tone="muted" />
        ) : null}
        {agents?.length === 0 ? (
          <SettingsRow title={AGENT_COPY.empty} tone="muted" />
        ) : null}
        {agents?.map((agent) => (
          <SettingsRow
            action={
              <RowAction
                accessibilityLabel={`Remove ${agent.name}`}
                disabled={revokeAgent.isPending}
                label={agent.pendingLabel ?? "Remove"}
                onPress={() => confirmRevoke(agent.clientId, agent.name)}
              />
            }
            detail={agent.detail}
            key={agent.clientId}
            leading={<Avatar image={agent.icon} name={agent.name} />}
            title={agent.name}
          />
        ))}
      </FormSection>
    </SettingsPage>
  );
}
