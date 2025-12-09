/// <reference types="bun" />

import { expect, test } from "bun:test";
import { dayFromLink, timeFromLink } from "./link-params";

test("a link's day or time is read, and one that is missing or isn't one is null", () => {
  expect(dayFromLink("2026-12-09")?.toString()).toBe("2026-12-09");
  expect(dayFromLink("tomorrow")).toBeNull();
  expect(dayFromLink("2026-02-30")).toBeNull();
  expect(dayFromLink(undefined)).toBeNull();
  expect(timeFromLink("09:30")?.toString()).toBe("09:30:00");
  expect(timeFromLink("soon")).toBeNull();
  expect(timeFromLink(undefined)).toBeNull();
});
