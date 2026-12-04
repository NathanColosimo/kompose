import { describe, expect, test } from "bun:test";
import {
  heartRateZones,
  workoutBlockStats,
  workoutStats,
} from "./workout-stats";

const details = {
  averageHeartRate: 142,
  distanceMeters: 5210,
  elevationGainMeters: 41.2,
  energyBurnedKcal: 791.6,
  heartRateZoneMinutes: [0, 10, 25, 20, 5, 0],
  maxHeartRate: 171,
  strain: 13.84,
};

describe("workoutStats", () => {
  test("puts the number first on the block", () => {
    expect(
      workoutBlockStats(details)
        .slice(0, 3)
        .map((stat) => stat.blockLabel)
    ).toEqual(["13.8 strain", "792 cal.", "142 bpm avg"]);
  });

  test("lists max heart rate only in the details", () => {
    expect(workoutStats(details).map((stat) => stat.key)).toEqual([
      "strain",
      "energyBurned",
      "averageHeartRate",
      "maxHeartRate",
      "distance",
      "elevationGain",
    ]);
    expect(workoutBlockStats(details).map((stat) => stat.key)).not.toContain(
      "maxHeartRate"
    );
  });

  test("leaves out what WHOOP didn't measure", () => {
    expect(
      workoutStats({ distanceMeters: 0, strain: null }).map((stat) => stat.key)
    ).toEqual([]);
  });
});

describe("heartRateZones", () => {
  test("gives each zone's time and share", () => {
    const zones = heartRateZones(details);
    expect(zones?.map((zone) => zone.time)).toEqual([
      "0m",
      "10m",
      "25m",
      "20m",
      "5m",
      "0m",
    ]);
    expect(zones?.[2]?.share).toBeCloseTo(25 / 60);
  });

  test("is null without zone times", () => {
    expect(heartRateZones({ strain: 5 })).toBeNull();
    expect(
      heartRateZones({ heartRateZoneMinutes: [0, 0, 0, 0, 0, 0], strain: 5 })
    ).toBeNull();
  });
});
