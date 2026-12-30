"use client";

import { clientEnv } from "@kompose/env/client";
import { useConnectedAgents } from "@kompose/state/hooks/use-connected-agents";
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

const MCP_URL = `${clientEnv.NEXT_PUBLIC_WEB_URL}/api/mcp`;

/** AI apps connected over MCP, each revocable. See documents/mcp.md. */
export function ConnectedAgentsSettings() {
  const { agentsQuery, revokeAgent } = useConnectedAgents();
  const agents = agentsQuery.data ?? [];

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(MCP_URL);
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
    <SettingsSection
      description="Let ChatGPT, Claude, and other MCP apps manage your tasks. Add this URL as a custom connector in the app."
      title="AI agents"
    >
      <div className="flex items-center gap-3 px-4 py-2.5">
        {/* Wraps rather than truncates: the /api/mcp end is what tells it
            apart from the site's own URL. */}
        <code className="min-w-0 flex-1 font-mono text-xs break-all">
          {MCP_URL}
        </code>
        <Button onClick={copyUrl} size="sm" type="button" variant="outline">
          <Copy />
          Copy
        </Button>
      </div>
      {agentsQuery.isLoading ? <SettingsRowSkeleton /> : null}
      {agentsQuery.isSuccess && agents.length === 0 ? (
        <SettingsEmpty>No apps connected yet.</SettingsEmpty>
      ) : null}
      {agents.map((agent) => (
        <SettingsRow
          action={
            <RemoveButton
              description="It will immediately lose access to your tasks."
              disabled={revokeAgent.isPending}
              label="Remove"
              name={agent.name}
              onConfirm={() => revoke(agent.clientId, agent.name)}
              pendingLabel={
                revokeAgent.isPending &&
                revokeAgent.variables === agent.clientId
                  ? "Removing…"
                  : null
              }
            />
          }
          detail={`Connected ${new Date(agent.connectedAt).toLocaleDateString()}`}
          image={agent.icon}
          key={agent.clientId}
          name={agent.name}
        />
      ))}
    </SettingsSection>
  );
}
