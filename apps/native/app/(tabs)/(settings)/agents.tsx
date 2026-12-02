import { useConnectedAgents } from "@kompose/state/hooks/use-connected-agents";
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

/** AI apps connected over MCP, each revocable. See documents/mcp.md. */
export default function AgentsScreen() {
  const { agentsQuery, revokeAgent } = useConnectedAgents();
  const agents = agentsQuery.data;

  const confirmRevoke = (clientId: string, name: string) => {
    Alert.alert(
      `Remove ${name}?`,
      "It will immediately lose access to your tasks.",
      [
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
      ]
    );
  };

  return (
    <SettingsPage>
      <FormSection
        footer="Let ChatGPT, Claude, and other MCP apps manage your tasks. Add this URL as a custom connector in the app."
        title="Connector URL"
      >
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
          <SettingsRow title="No apps connected yet." tone="muted" />
        ) : null}
        {agents?.map((agent) => (
          <SettingsRow
            action={
              <RowAction
                accessibilityLabel={`Remove ${agent.name}`}
                disabled={revokeAgent.isPending}
                label={
                  revokeAgent.isPending &&
                  revokeAgent.variables === agent.clientId
                    ? "Removing…"
                    : "Remove"
                }
                onPress={() => confirmRevoke(agent.clientId, agent.name)}
              />
            }
            detail={`Connected ${new Date(agent.connectedAt).toLocaleDateString()}`}
            key={agent.clientId}
            leading={<Avatar image={agent.icon} name={agent.name} />}
            title={agent.name}
          />
        ))}
      </FormSection>
    </SettingsPage>
  );
}
