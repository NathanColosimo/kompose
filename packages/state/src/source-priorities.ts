import type { SourcePriority } from "@kompose/api/routers/days/contract";
import type { PluginId } from "@kompose/plugins";
import { pluginIds, pluginName } from "@kompose/plugins";

type Metric = SourcePriority["metric"];

const labels: Record<Metric, [group: string, name: string]> = {
  nutrition_intake: ["Nutrition", "Nutrition"],
  sleep: ["Sleep and recovery", "Sleep"],
  recovery_score: ["Sleep and recovery", "Recovery"],
  energy_burned_kcal: ["Activity", "Calories burned"],
  steps: ["Activity", "Steps"],
  strain: ["Activity", "Strain"],
};

const intakeNames = {
  energy_eaten_kcal: "Calories eaten",
  carbohydrates_g: "Carbs",
  fat_g: "Fat",
  protein_g: "Protein",
};

const readingNames = {
  ...intakeNames,
  energy_burned_kcal: labels.energy_burned_kcal[1],
  recovery_score: labels.recovery_score[1],
  steps: labels.steps[1],
  strain: labels.strain[1],
  energy_target_kcal: "Calorie target",
  carbohydrates_target_g: "Carb target",
  fat_target_g: "Fat target",
  protein_target_g: "Protein target",
  sleep_duration_min: "Sleep duration",
  sleep_performance: "Sleep score",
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
    editorKey: [metrics.join(), defaults.join()].join("/"),
    defaults,
    id,
    metrics,
    summary,
    title,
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
      reported.length === Object.keys(intakeNames).length &&
      reported.every((name) => name in intakeNames)
    ) {
      return "Intake without targets";
    }
    return `${reported.map((name) => readingNames[name]).join(", ")} only`;
  });
  return coverage.join(" · ");
}
