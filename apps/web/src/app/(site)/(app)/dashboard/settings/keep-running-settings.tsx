"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { desktopBridge } from "@/lib/desktop";
import { SettingsSection } from "./settings-section";

const keepRunningKey = ["desktop-keep-running"] as const;

export function KeepRunningSettings() {
  const queryClient = useQueryClient();
  const keepRunning = useQuery({
    queryKey: keepRunningKey,
    queryFn: () => desktopBridge().getKeepRunning(),
    networkMode: "always",
  });
  const save = useMutation({
    mutationFn: (keep: boolean) => desktopBridge().setKeepRunning(keep),
    networkMode: "always",
    onError: () => {
      toast.error("Couldn't change what closing the window does.");
    },
    onSuccess: (_, keep) => {
      queryClient.setQueryData(keepRunningKey, keep);
    },
  });
  if (keepRunning.data === undefined) {
    return null;
  }
  const hasTray = keepRunning.data !== null;

  return (
    <SettingsSection
      description="The command bar shortcut and alerts work while Kompose is running."
      title="Closing the window"
    >
      <label
        className="flex items-center gap-3 px-4 py-3"
        htmlFor="keep-running"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm">Keep Kompose running</span>
          <span className="text-muted-foreground text-xs">
            {hasTray
              ? "Its icon in the tray opens it again or quits it."
              : "This desktop has no tray for its icon, so closing the window quits Kompose."}
          </span>
        </span>
        <Switch
          checked={save.isPending ? save.variables : keepRunning.data === true}
          disabled={!hasTray}
          id="keep-running"
          onCheckedChange={(keep) => save.mutate(keep)}
        />
      </label>
    </SettingsSection>
  );
}
