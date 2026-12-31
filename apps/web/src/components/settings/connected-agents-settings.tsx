import {
  AGENT_COPY,
  useConnectedAgents,
} from "@kompose/state/hooks/use-connected-agents";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  RemoveButton,
  SettingsEmpty,
  SettingsRow,
  SettingsRowSkeleton,
  SettingsSection,
} from "./settings-section";

/** AI apps connected over MCP, each revocable. See documents/mcp.md. */
export function ConnectedAgentsSettings() {
  const { agents = [], agentsQuery, revokeAgent } = useConnectedAgents();
  const mcpUrl = `${window.location.origin}/api/mcp`;

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      toast.success("MCP URL copied.");
    } catch {
      // The browser can refuse, and there is no clipboard at all without HTTPS.
      toast.error("Couldn't copy the URL. Select it and copy it yourself.");
    }
  };

  const revoke = (clientId: string, name: string) =>
    revokeAgent.mutate(clientId, {
      onError: () => toast.error(`Failed to remove ${name}.`),
      onSuccess: () => toast.success(`${name} can no longer use Kompose.`),
    });

  return (
    <SettingsSection description={AGENT_COPY.connector} title="AI agents">
      <div className="flex items-center gap-3 px-4 py-2.5">
        {/* Wraps rather than truncates: the /api/mcp end is what tells it
            apart from the site's own URL. */}
        <code className="min-w-0 flex-1 font-mono text-xs break-all">
          {mcpUrl}
        </code>
        <Button
          onClick={() => {
            void copyUrl();
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          <Copy />
          Copy
        </Button>
      </div>
      {agentsQuery.isLoading ? <SettingsRowSkeleton /> : null}
      {agentsQuery.isSuccess && agents.length === 0 ? (
        <SettingsEmpty>{AGENT_COPY.empty}</SettingsEmpty>
      ) : null}
      {agents.map((agent) => (
        <SettingsRow
          action={
            <RemoveButton
              description={AGENT_COPY.remove}
              disabled={revokeAgent.isPending}
              label="Remove"
              name={agent.name}
              onConfirm={() => revoke(agent.clientId, agent.name)}
              pendingLabel={agent.pendingLabel}
            />
          }
          detail={agent.detail}
          image={agent.icon}
          key={agent.clientId}
          name={agent.name}
        />
      ))}
    </SettingsSection>
  );
}
