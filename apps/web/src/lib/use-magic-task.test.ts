import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { loadParser } from "./use-magic-task";

// Bun has workers but no shared ones, like Chrome on Android.
test("a page without shared workers reads dates in a worker of its own", async () => {
  const parser = await loadParser();
  const task = await parser.parse({
    now: Temporal.ZonedDateTime.from(
      "2026-10-23T10:00:00-04:00[America/New_York]"
    ),
    tags: [],
    text: "Dentist tomorrow 3pm",
  });
  expect(task.title).toBe("Dentist");
  expect(task.startDate?.toString()).toBe("2026-10-24");
  expect(task.startTime?.toString()).toBe("15:00:00");
});
