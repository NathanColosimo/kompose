import type { SourcePriority } from "@kompose/api/routers/days/contract";
import type { PluginId } from "@kompose/plugins";
import { pluginIds, pluginName } from "@kompose/plugins";

type Metric = SourcePriority["metric"];

const labels: Record<Metric, [group: string, name: string]> = {
  carbohydrates_g: ["Nutrition", "Carbs"],
  carbohydrates_target_g: ["Nutrition", "Carb target"],
  energy_burned_kcal: ["Activity", "Calories burned"],
  energy_eaten_kcal: ["Nutrition", "Calories eaten"],
  energy_target_kcal: ["Nutrition", "Calorie target"],
  fat_g: ["Nutrition", "Fat"],
  fat_target_g: ["Nutrition", "Fat target"],
  protein_g: ["Nutrition", "Protein"],
  protein_target_g: ["Nutrition", "Protein target"],
  recovery_score: ["Sleep and recovery", "Recovery"],
  sleep_duration_min: ["Sleep and recovery", "Sleep duration"],
  sleep_performance: ["Sleep and recovery", "Sleep performance"],
  steps: ["Activity", "Steps"],
  strain: ["Activity", "Strain"],
};

// Merge partial rankings by taking the first source that no metric puts
// behind another remaining source. A cycle means the priorities disagree.
function commonOrder(choices: SourcePriority[], defaults: PluginId[]) {
  const remaining = new Set(defaults);
  const order: PluginId[] = [];
  while (remaining.size) {
    const next = defaults.find(
      (id) =>
        remaining.has(id) &&
        choices.every(
          ({ sources }) =>
            !sources.includes(id) ||
            sources.find((source) => remaining.has(source)) === id
        )
    );
    if (!next) {
      return null;
    }
    order.push(next);
    remaining.delete(next);
  }
  return order;
}

function scope(id: string, title: string, choices: SourcePriority[]) {
  const defaults = pluginIds.filter((plugin) =>
    choices.some((choice) => choice.sources.includes(plugin))
  );
  const current = commonOrder(choices, defaults);
  let summary = "Mixed priorities";
  if (current) {
    summary = current.map(pluginName).join(" → ");
    if (current.join() === defaults.join()) {
      summary += " · Default";
    }
  }
  const metrics = choices.map(({ metric }) => metric);
  const names = metrics.map((metric) => labels[metric][1]);
  return {
    choices,
    current,
    editorKey: [metrics.join(), defaults.join()].join("/"),
    defaults,
    id,
    metrics,
    summary,
    title,
    description:
      metrics.length === 1
        ? "Only this metric will change."
        : `Replace the order for ${names.join(", ")}.`,
  };
}
export type SourceScope = ReturnType<typeof scope>;

export function sourceScopes(choices: SourcePriority[]) {
  const groups = new Set(choices.map(({ metric }) => labels[metric][0]));
  const scopes: SourceScope[] = [];
  if (groups.size > 1) {
    scopes.push(
      scope("all", `All health metrics (${choices.length})`, choices)
    );
  }
  for (const group of groups) {
    const members = choices.filter(({ metric }) => labels[metric][0] === group);
    if (members.length > 1) {
      scopes.push(
        scope(group, `All ${group.toLowerCase()} (${members.length})`, members)
      );
    }
    for (const choice of members) {
      scopes.push(scope(choice.metric, labels[choice.metric][1], [choice]));
    }
  }
  return scopes;
}

export function sourceCoverage({ choices }: SourceScope, id: PluginId) {
  const covered = choices.filter((choice) => choice.sources.includes(id));
  return covered.length < choices.length
    ? `${covered.map(({ metric }) => labels[metric][1]).join(", ")} only`
    : undefined;
}
