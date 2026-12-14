"use client";

import type { DesktopCommandBarShortcutPresetId } from "@kompose/desktop";
import { desktopCommandBarShortcutPresets } from "@kompose/desktop";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { desktopBridge } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { SettingsSection } from "./settings-section";

const shortcutKey = ["desktop-shortcut"] as const;

export function DesktopShortcutSettings() {
  const queryClient = useQueryClient();
  const shortcut = useQuery({
    queryKey: shortcutKey,
    queryFn: async () => {
      try {
        return await desktopBridge().getShortcut();
      } catch (cause) {
        throw new Error("Could not load the command bar shortcut.", { cause });
      }
    },
    networkMode: "always",
    refetchOnWindowFocus: false,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (presetId: DesktopCommandBarShortcutPresetId) =>
      desktopBridge().setShortcut(presetId),
    networkMode: "always",
    onSuccess: async (_, presetId) => {
      // A retry from the global error toast may still be reading the old choice.
      await queryClient.cancelQueries({ queryKey: shortcutKey });
      queryClient.setQueryData(shortcutKey, presetId);
      toast.success("Shortcut updated.");
    },
    onError: (error) => {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to update desktop command bar shortcut."
      );
    },
  });
  const isBusy = shortcut.isFetching || save.isPending;
  const selectedPresetId = save.isPending ? save.variables : shortcut.data;

  return (
    <SettingsSection
      description="Opens the command bar from anywhere on your computer."
      title="Command bar shortcut"
    >
      {/* Disabling the radios while busy drops focus and breaks arrow keys. */}
      <fieldset
        aria-busy={isBusy}
        className="divide-y transition-opacity aria-busy:opacity-50"
      >
        <legend className="sr-only">Command bar shortcut</legend>
        {desktopCommandBarShortcutPresets.map((preset) => {
          const isSelected = preset.id === selectedPresetId;
          return (
            <label
              className="hover:bg-muted/50 has-focus-visible:bg-muted/50 flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm transition-colors"
              key={preset.id}
            >
              <input
                checked={isSelected}
                className="sr-only"
                name="command-bar-shortcut"
                onChange={() => {
                  if (!isBusy) {
                    save.mutate(preset.id);
                  }
                }}
                type="radio"
                value={preset.id}
              />
              <Check className={cn("size-4", isSelected ? "" : "invisible")} />
              <span className="flex-1">{preset.label}</span>
              <span className="text-muted-foreground font-mono text-xs">
                {preset.accelerator}
              </span>
            </label>
          );
        })}
      </fieldset>
    </SettingsSection>
  );
}
