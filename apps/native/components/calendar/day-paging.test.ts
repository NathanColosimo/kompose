/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import type { DayStrip } from "./day-paging";
import {
  eventDays,
  jumpedStrip,
  releasePage,
  stripSlots,
  weekOf,
} from "./day-paging";

const day = (date: string) => Temporal.PlainDate.from(date);

/** A three-day strip that started on Dec 2 and rests `pages` pages on. */
function restingStrip(pages: number): DayStrip {
  const date = day("2026-12-02").add({ days: pages * 3 });
  return { center: date, count: 3, date, origin: day("2026-12-02") };
}

const TODAY = day("2026-12-02");

/** The days drawn, in order. */
function drawn(strip: DayStrip, settled: DayStrip | null) {
  return stripSlots(strip, settled, TODAY).map((slot) =>
    strip.origin.add({ days: slot }).toString()
  );
}

test("at rest, two pages each side of the one in view are drawn", () => {
  const strip = restingStrip(1);
  expect(stripSlots(strip, strip, TODAY)).toEqual([
    -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
  ]);
});

test("turning a page draws nothing new until the strip comes to rest", () => {
  const rest = restingStrip(0);
  const turning = { ...rest, date: day("2026-12-05") };
  expect(drawn(turning, rest)).toEqual(drawn(rest, rest));

  // A second swipe before it rests reaches the edge of what is drawn.
  const again = { ...turning, center: turning.date, date: day("2026-12-08") };
  expect(drawn(again, rest)).toEqual(drawn(rest, rest));
});

test("events are loaded for every day drawn, on any day of the week and during a turn", () => {
  const origin = day("2026-11-01");
  for (let weekday = 0; weekday < 7; weekday += 1) {
    const picked = day("2026-12-06").add({ days: weekday });
    const rest = {
      center: weekOf(picked),
      count: 7,
      date: weekOf(picked),
      origin,
    };
    for (const pages of [-1, 1]) {
      const next = picked.add({ days: pages * 7 });
      // Turned, with the old page's neighbours drawn until it settles.
      const turned = { ...rest, date: weekOf(next) };
      const { first, last } = eventDays(next);
      for (const shown of drawn(turned, rest)) {
        expect(Temporal.PlainDate.compare(shown, first)).toBeGreaterThanOrEqual(
          0
        );
        expect(Temporal.PlainDate.compare(shown, last)).toBeLessThanOrEqual(0);
      }
    }
  }
});

test("a jump shows the new date in the slot the old one had", () => {
  const jumped = jumpedStrip(restingStrip(2), day("2027-03-10"), 3);
  expect(jumped.origin.toString()).toBe("2027-03-04");
  expect(jumped.origin.until(jumped.date).days).toBe(6);
});

test("a jump draws the new page and keeps the days already drawn", () => {
  const before = restingStrip(2);
  // `before` stands for the deferred copy, which still holds the old days.
  const near = jumpedStrip(before, day("2026-12-02"), 3);
  expect(drawn(near, before)).toEqual(drawn(before, before));

  const far = jumpedStrip(before, day("2027-03-10"), 3);
  expect(drawn(far, before)).toEqual([
    ...drawn(before, before),
    "2027-03-10",
    "2027-03-11",
    "2027-03-12",
  ]);
});

test("today's page stays drawn however far the strip is from it", () => {
  const far = jumpedStrip(restingStrip(0), day("2027-03-10"), 3);
  expect(drawn(far, null)).toEqual([
    "2026-12-02",
    "2026-12-03",
    "2026-12-04",
    "2027-03-10",
    "2027-03-11",
    "2027-03-12",
  ]);
});

test("a change of day count drops neighbours drawn at the old width", () => {
  const before = restingStrip(0);
  const oneDay = jumpedStrip(before, before.date, 1);
  expect(stripSlots(oneDay, before, TODAY)).toEqual([0]);
  expect(stripSlots(oneDay, oneDay, TODAY)).toEqual([-2, -1, 0, 1, 2]);
});

test("the day of a dragged block stays drawn however far the drag pages", () => {
  const far = restingStrip(4);
  expect(stripSlots(far, far, TODAY).slice(0, 4)).toEqual([0, 1, 2, 6]);
  // Its whole page, for a bar that runs over several of the page's days.
  const kept = stripSlots(far, far, TODAY, day("2026-12-06"));
  expect(kept.slice(0, 6)).toEqual([0, 1, 2, 3, 4, 5]);
});

test("a slow release goes to the nearest page", () => {
  expect(releasePage(0.4, 0)).toBe(0);
  expect(releasePage(0.6, 100)).toBe(1);
  expect(releasePage(-0.6, -100)).toBe(-1);
});

test("a fling pages in its direction, however short the drag", () => {
  expect(releasePage(0.1, 900)).toBe(1);
  expect(releasePage(-0.1, -900)).toBe(-1);
  // A fling back toward the page it started on returns to it.
  expect(releasePage(0.7, -900)).toBe(0);
});

test("a week starts on its Sunday", () => {
  const weekOfDay = (date: string) => weekOf(day(date)).toString();
  expect(weekOfDay("2026-12-09")).toBe("2026-12-06");
  expect(weekOfDay("2026-12-06")).toBe("2026-12-06");
  expect(weekOfDay("2026-12-12")).toBe("2026-12-06");
});
