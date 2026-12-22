import { expect, test } from "bun:test";
import { calendarLinkDate, calendarLinkFromArgs } from "./calendar-link";

test("desktop calendar links accept the widget and host forms and leave auth alone", () => {
  for (const path of ["kompose:///calendar", "kompose://calendar"]) {
    expect(calendarLinkDate(`${path}?date=2026-12-15`)).toBe("2026-12-15");
  }
  expect(calendarLinkDate("kompose:///calendar?date=2026-02-29")).toBeNull();
  for (const path of [
    "kompose://elsewhere/calendar",
    "kompose://calendar/settings",
    "com.nathancolosimo.kompose://auth/callback",
  ]) {
    expect(calendarLinkDate(`${path}?date=2026-12-15`)).toBeNull();
  }
});

test("desktop launches find a calendar day among flags and ignore sign-in links", () => {
  const args = [
    "kompose",
    "--flag",
    "com.nathancolosimo.kompose://auth/callback",
  ];
  expect(calendarLinkFromArgs(args)).toBeNull();
  expect(
    calendarLinkFromArgs([
      ...args,
      "kompose://calendar?date=2026-12-15",
      "--other",
    ])
  ).toBe("2026-12-15");
});
