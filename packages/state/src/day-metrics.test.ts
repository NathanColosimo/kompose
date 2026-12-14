import { expect, test } from "bun:test";
import { dayMetricGroups } from "./day-metrics";

test("skips an empty group even when the day has a goal for it", () => {
  const groups = dayMetricGroups({
    energy_target_kcal: 2000,
    fat_g: 0,
    fat_target_g: 0,
    recovery_score: 66.7,
  });

  const zero = (0).toLocaleString();
  expect(groups).toEqual([
    [expect.objectContaining({ amount: 66.7, value: "67%" })],
    [expect.objectContaining({ goal: zero, unit: "g", value: zero })],
  ]);
});
