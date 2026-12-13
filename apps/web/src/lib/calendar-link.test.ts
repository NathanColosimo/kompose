/// <reference types="bun" />

import { expect, test } from "bun:test";
import { calendarDestination } from "./calendar-link";

test("only the requested day travels through sign-in", () => {
  const query = "?date=2028-02-29&next=https://example.com";
  const login = calendarDestination("/login", query);
  expect(login).toBe("/login?date=2028-02-29");
  expect(
    calendarDestination(
      "/dashboard",
      new URL(login, "https://example.org").search
    )
  ).toBe("/dashboard?date=2028-02-29");
  for (const value of [
    "date=2026-02-29",
    "date=2026-11-11T12:00",
    "date=2026-11-11&date=2026-11-12",
  ]) {
    expect(calendarDestination("/dashboard", value)).toBe("/dashboard");
  }
});
