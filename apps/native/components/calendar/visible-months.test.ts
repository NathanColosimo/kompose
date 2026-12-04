/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { visibleMonthsTitle } from "./visible-months";

const title = (first: string, count: number) =>
  visibleMonthsTitle(Temporal.PlainDate.from(first), count, "en-US");

test("days in one month show it in full", () => {
  expect(title("2026-12-02", 3)).toBe("December 2026");
  expect(title("2026-12-31", 1)).toBe("December 2026");
});

test("days across two months show both, short", () => {
  expect(title("2026-11-29", 3)).toBe("Nov – Dec 2026");
});

test("days across a new year show each month's year", () => {
  expect(title("2026-12-31", 2)).toBe("Dec 2026 – Jan 2027");
});
