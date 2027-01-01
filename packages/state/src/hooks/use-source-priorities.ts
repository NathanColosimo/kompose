import type { PluginId } from "@kompose/plugins";
import { pluginName } from "@kompose/plugins";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DAY_DATA_QUERY_KEY, refreshDayData } from "../atoms/day-data";
import { useStateConfig } from "../config";
import { errorMessage } from "../errors";
import type { SourceScope } from "../source-priorities";
import { sourceCoverage, sourceScopes } from "../source-priorities";

export function useSourcePriorities() {
  const { orpc } = useStateConfig();
  return useQuery({
    queryFn: () => orpc.days.sourcePriorities(),
    // A days event or reconnect refreshes both readings and choices.
    queryKey: [...DAY_DATA_QUERY_KEY, "source-priorities"],
    select: sourceScopes,
  });
}

export function useSourceEditor(scope: SourceScope, onSaved: () => void) {
  const { orpc } = useStateConfig();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<PluginId[]>();
  const { current, defaults, metrics } = scope;
  const order = draft ?? current ?? defaults;
  const isDefault = order.join(",") === defaults.join(",");

  const save = useMutation({
    mutationFn: () =>
      orpc.days.setSourcePriority({
        metrics,
        sources: isDefault ? null : order,
      }),
    onSuccess: () => refreshDayData(queryClient),
  });

  const rows = order.map((id, index) => {
    const name = pluginName(id);
    function move(offset: number) {
      const next = [...order];
      next.splice(index, 1);
      next.splice(index + offset, 0, id);
      setDraft(next);
    }
    return {
      id,
      name,
      coverage: sourceCoverage(scope, id),
      up: !save.isPending && index > 0 ? () => move(-1) : undefined,
      down:
        !save.isPending && index < order.length - 1 ? () => move(1) : undefined,
    };
  });
  return {
    rows,
    apply: () => save.mutate(undefined, { onSuccess: onSaved }),
    applyLabel: metrics.length > 1 ? `Apply to all ${metrics.length}` : "Save",
    canApply: !save.isPending && order.join(",") !== current?.join(","),
    defaultLabel: defaults.map(pluginName).join(" → "),
    error: save.error ? errorMessage(save.error) : null,
    canReset: !(save.isPending || isDefault),
    pending: save.isPending,
    reset: () => setDraft(defaults),
  };
}
