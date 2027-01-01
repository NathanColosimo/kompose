import type { SourcePriority } from "@kompose/api/routers/days/contract";
import type { PluginId } from "@kompose/plugins";
import { pluginIds, pluginName } from "@kompose/plugins";
import { nutritionIntake, readingNames } from "@kompose/plugins/metrics";

export const sourceHelp =
  "The calendar tries sources in order until one has data for that day.";

type Metric = SourcePriority["metric"];

const labels: Record<Metric, [group: string, name: string]> = {
  nutrition_intake: ["Nutrition", "Nutrition"],
  sleep: ["Sleep and recovery", "Sleep"],
  recovery_score: ["Sleep and recovery", readingNames.recovery_score],
  energy_burned_kcal: ["Activity", readingNames.energy_burned_kcal],
  steps: ["Activity", readingNames.steps],
  strain: ["Activity", readingNames.strain],
};

// A source can go next if no remaining ranking puts another source ahead
// of it. If all sources are blocked, the group has mixed priorities.
function commonOrder(choices: SourcePriority[], defaults: PluginId[]) {
  const order: PluginId[] = [];
  while (order.length < defaults.length) {
    const blocked = new Set(
      choices.flatMap(({ sources }) =>
        sources.filter((id) => !order.includes(id)).slice(1)
      )
    );
    const next = defaults.find(
      (id) => !(order.includes(id) || blocked.has(id))
    );
    if (!next) {
      return null;
    }
    order.push(next);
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
    if (current.join(",") === defaults.join(",")) {
      summary += " · Default";
    }
  }
  const metrics = choices.map(({ metric }) => metric);
  const names = metrics.map((metric) => labels[metric][1]);
  const description: string[] = [];
  if (metrics.length > 1) {
    description.push(`Replace the order for ${names.join(", ")}.`);
  }
  if (metrics.includes("nutrition_intake")) {
    description.push(
      "Calories eaten, protein, carbs and fat come from one diary each day, along with their targets. Missing values stay blank."
    );
  }
  if (metrics.includes("sleep")) {
    description.push(
      "Sleep duration and score come from the same source each night."
    );
  }
  return {
    choices,
    current,
    editorKey: [metrics.join(","), defaults.join(",")].join("/"),
    defaults,
    id,
    metrics,
    summary,
    title,
    warning: current
      ? undefined
      : "Priorities differ. Start from the default order.",
    description: description.join(" ") || "Only this metric will change.",
  };
}
export type SourceScope = ReturnType<typeof scope>;

export function sourceScopes(choices: SourcePriority[]) {
  const groups = new Set(choices.map(({ metric }) => labels[metric][0]));
  const scopes: SourceScope[] = [];
  if (groups.size > 1) {
    scopes.push(scope("all", "All health data", choices));
  }
  for (const group of groups) {
    const members = choices.filter(({ metric }) => labels[metric][0] === group);
    if (members.length > 1) {
      scopes.push(scope(group, group, members));
    }
    for (const choice of members) {
      scopes.push(scope(choice.metric, labels[choice.metric][1], [choice]));
    }
  }
  return scopes;
}

export function sourceCoverage({ choices }: SourceScope, id: PluginId) {
  const covered = choices.filter((choice) => choice.sources.includes(id));
  if (
    covered.length === choices.length &&
    !covered.some((choice) => choice.partialCoverage?.[id])
  ) {
    return;
  }
  const coverage = covered.map(({ metric, partialCoverage }) => {
    const reported = partialCoverage?.[id];
    if (!reported) {
      return covered.length === 1
        ? `${labels[metric][1]} only`
        : labels[metric][1];
    }
    if (
      reported.length === Object.keys(nutritionIntake).length &&
      reported.every((name) => name in nutritionIntake)
    ) {
      return "Intake without targets";
    }
    return `${reported.map((name) => readingNames[name]).join(", ")} only`;
  });
  return coverage.join(" · ");
}
