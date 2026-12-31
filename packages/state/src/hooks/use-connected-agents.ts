import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useStateConfig } from "../config";

const CONNECTED_AGENTS_QUERY_KEY = ["connected-agents"] as const;

export const AGENT_COPY = {
  connector:
    "Let ChatGPT, Claude, and other MCP apps manage your tasks. Add this URL as a custom connector in the app.",
  empty: "No apps connected yet.",
  remove: "It will immediately lose access to your tasks.",
};

/** AI agents (MCP clients) the user has allowed to use their account. */
export function useConnectedAgentsQuery() {
  const { orpc } = useStateConfig();
  return useQuery({
    queryFn: () => orpc.agents.list(),
    queryKey: CONNECTED_AGENTS_QUERY_KEY,
  });
}

export function useConnectedAgents() {
  const agentsQuery = useConnectedAgentsQuery();
  const queryClient = useQueryClient();
  const { orpc } = useStateConfig();
  const revokeAgent = useMutation({
    mutationFn: (clientId: string) => orpc.agents.revoke({ clientId }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: CONNECTED_AGENTS_QUERY_KEY }),
  });

  const agents = agentsQuery.data?.map((agent) => ({
    ...agent,
    detail: `Connected ${new Date(agent.connectedAt).toLocaleDateString()}`,
    pendingLabel:
      revokeAgent.isPending && revokeAgent.variables === agent.clientId
        ? "Removing…"
        : null,
  }));
  return { agents, agentsQuery, revokeAgent };
}
