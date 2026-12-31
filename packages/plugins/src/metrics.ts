// A diary includes both intake and targets. A sleep score describes the
// same night's sleep as its duration. Choose each record as a whole.
export const nutritionIntake = {
  energy_eaten_kcal: "Calories eaten",
  carbohydrates_g: "Carbs",
  fat_g: "Fat",
  protein_g: "Protein",
};
export const nutritionTargets = {
  energy_target_kcal: "Calorie target",
  carbohydrates_target_g: "Carb target",
  fat_target_g: "Fat target",
  protein_target_g: "Protein target",
};
const sleep = {
  sleep_duration_min: "Sleep duration",
  sleep_performance: "Sleep score",
};
const individual = {
  energy_burned_kcal: "Calories burned",
  recovery_score: "Recovery",
  steps: "Steps",
  strain: "Strain",
};

export const readingNames = {
  ...nutritionIntake,
  ...nutritionTargets,
  ...sleep,
  ...individual,
};
export type DayMetric = keyof typeof readingNames;

const isIn = <Group extends object>(
  group: Group,
  metric: PropertyKey
): metric is keyof Group => metric in group;

export function priorityMetric(metric: DayMetric) {
  if (isIn(sleep, metric)) {
    return "sleep" as const;
  }
  if (isIn(nutritionIntake, metric) || isIn(nutritionTargets, metric)) {
    return "nutrition_intake" as const;
  }
  return metric;
}
