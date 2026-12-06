/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  alertChoice,
  alertLabel,
  alertMenu,
  remindersFor,
} from "./event-alerts";

const TEN_BY_DEFAULT = {
  defaultReminders: [{ method: "popup", minutes: 10 }],
};

test("a timed event's alert reads as how long before", () => {
  expect(
    [0, 5, 60, 90, 120, 1440, 2880].map((m) => alertLabel(m, false))
  ).toEqual([
    "At time of event",
    "5 minutes before",
    "1 hour before",
    "90 minutes before",
    "2 hours before",
    "1 day before",
    "2 days before",
  ]);
});

test("an all-day event's alert reads as a time on an earlier day", () => {
  expect([900, 2340, 10, -540].map((m) => alertLabel(m, true))).toEqual([
    "1 day before at 9:00 AM",
    "2 days before at 9:00 AM",
    "1 day before at 11:50 PM",
    "On the day at 9:00 AM",
  ]);
});

test("the menu names the calendar's default and checks what the event has", () => {
  const menu = alertMenu({
    allDay: false,
    calendar: TEN_BY_DEFAULT,
    reminders: { useDefault: true },
  });
  expect(menu.chip).toBe("Default (10 minutes before)");
  expect(menu.options.map(({ label }) => label)).toEqual([
    "Calendar default (10 minutes before)",
    "None",
    "At time of event",
    "5 minutes before",
    "10 minutes before",
    "15 minutes before",
    "30 minutes before",
    "1 hour before",
    "1 day before",
  ]);
});

test("an alert set in Google Calendar that isn't a usual one is in the menu", () => {
  const menu = alertMenu({
    allDay: false,
    calendar: TEN_BY_DEFAULT,
    reminders: {
      overrides: [{ method: "popup", minutes: 45 }],
      useDefault: false,
    },
  });
  expect(menu.chip).toBe("45 minutes before");
  expect(menu.options.map(({ value }) => value)).toEqual([
    "default",
    "none",
    "0",
    "5",
    "10",
    "15",
    "30",
    "45",
    "60",
    "1440",
  ]);
});

test("several alerts show as a count and stay until another choice is made", () => {
  const reminders = {
    overrides: [
      { method: "popup", minutes: 10 },
      { method: "popup", minutes: 60 },
    ],
    useDefault: false,
  };
  expect(alertChoice(reminders)).toBe("several");
  const menu = alertMenu({ allDay: false, calendar: undefined, reminders });
  expect(menu.chip).toBe("2 alerts");
  expect(menu.options.at(-1)).toEqual({ label: "2 alerts", value: "several" });
});

test("an all-day event's menu is times of day, and its default isn't known", () => {
  const menu = alertMenu({
    allDay: true,
    calendar: TEN_BY_DEFAULT,
    reminders: { useDefault: true },
  });
  expect(menu.chip).toBe("Calendar default");
  expect(menu.options.map(({ label }) => label)).toEqual([
    "Calendar default",
    "None",
    "1 day before at 9:00 AM",
    "2 days before at 9:00 AM",
    "7 days before at 9:00 AM",
  ]);
});

test("a choice is saved as Google takes it, keeping email reminders", () => {
  const current = {
    overrides: [
      { method: "email", minutes: 30 },
      { method: "popup", minutes: 10 },
    ],
    useDefault: false,
  };
  expect(remindersFor("default", current)).toEqual({ useDefault: true });
  expect(remindersFor("none", current)).toEqual({
    overrides: [{ method: "email", minutes: 30 }],
    useDefault: false,
  });
  expect(remindersFor("60", current)).toEqual({
    overrides: [
      { method: "email", minutes: 30 },
      { method: "popup", minutes: 60 },
    ],
    useDefault: false,
  });
  expect(remindersFor("15", { useDefault: true })).toEqual({
    overrides: [{ method: "popup", minutes: 15 }],
    useDefault: false,
  });
});
