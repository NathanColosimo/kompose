import { describe, expect, test } from "bun:test";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import {
  currentDateAtom,
  eventWindowsAtom,
  monthWindows,
  timezoneAtom,
  visibleDaysCountAtom,
} from "./current-date";

const timeZone = "America/New_York";

describe("monthWindows", () => {
  test("covers each touched month, from midnight on the 1st to the next 1st", () => {
    expect(
      monthWindows(
        Temporal.PlainDate.from("2026-10-25"),
        Temporal.PlainDate.from("2026-11-08"),
        timeZone
      )
    ).toEqual([
      { timeMax: "2026-11-01T04:00:00Z", timeMin: "2026-10-01T04:00:00Z" },
      // November starts in EDT and ends in EST.
      { timeMax: "2026-12-01T05:00:00Z", timeMin: "2026-11-01T04:00:00Z" },
    ]);
  });

  test("paging one view either way stays inside the loaded months", () => {
    const store = createStore();
    store.set(timezoneAtom, timeZone);
    for (let day = 0; day < 366; day += 1) {
      const start = Temporal.PlainDate.from("2026-01-01").add({ days: day });
      store.set(currentDateAtom, start);
      for (let count = 1; count <= 7; count += 1) {
        store.set(visibleDaysCountAtom, count);
        const loaded = store.get(eventWindowsAtom);
        for (const pageStart of [
          start.subtract({ days: count }),
          start.add({ days: count }),
        ]) {
          for (let offset = 0; offset < count; offset += 1) {
            const midnight = pageStart
              .add({ days: offset })
              .toZonedDateTime(timeZone)
              .toInstant();
            expect(
              loaded.some(
                ({ timeMin, timeMax }) =>
                  Temporal.Instant.compare(timeMin, midnight) <= 0 &&
                  Temporal.Instant.compare(midnight, timeMax) < 0
              )
            ).toBe(true);
          }
        }
      }
    }
  });
});
