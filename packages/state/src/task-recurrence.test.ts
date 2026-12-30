/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { ChecklistItem } from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { getTaskRecurrenceDisplayText, scopeToAsk } from "./task-recurrence";

test("a task's repeat says its days in the week's order, and its end", () => {
  expect(
    getTaskRecurrenceDisplayText({
      byDay: ["FR", "MO"],
      count: 10,
      freq: "WEEKLY",
      interval: 1,
    })
  ).toBe("Every week on Mon and Fri, 10 times");
  expect(
    getTaskRecurrenceDisplayText({
      byMonthDay: 31,
      freq: "MONTHLY",
      interval: 2,
      until: "2027-03-31",
    })
  ).toBe("Every 2 months on the 31st until Mar 31, 2027");
});

const stretch = { done: false, text: "Stretch" };
const shower = { done: true, text: "Shower" };

const day = {
  checklist: [stretch, shower],
  seriesMasterId: "series",
  startDate: Temporal.PlainDate.from("2026-12-30"),
};

/** What saving `checklist` over a repeating task with [stretch, shower] does. */
const saving = (checklist: ChecklistItem[]) => scopeToAsk(day, { checklist });

test("ticking or unticking items of a repeating task applies to this occurrence and asks nothing", () => {
  expect(
    saving([
      { ...stretch, done: true },
      { ...shower, done: false },
    ])
  ).toBeNull();
});

test("a repeating task asks how far a checklist's new text, order or number of items goes", () => {
  expect(saving([{ ...stretch, text: "Yoga" }, shower])).toBe("this");
  expect(saving([shower, stretch])).toBe("this");
  expect(saving([stretch])).toBe("this");
  expect(saving([stretch, shower, { ...stretch, text: "Coffee" }])).toBe(
    "this"
  );
});

test("one day of a repeat asks nothing without a day, unless the repeat itself changes", () => {
  expect(scopeToAsk(day, { startDate: null })).toBeNull();
  const waiting = { ...day, startDate: null };
  expect(scopeToAsk(waiting, { title: "Run" })).toBeNull();
  expect(scopeToAsk(waiting, { startDate: day.startDate })).toBeNull();
  expect(scopeToAsk(day, { recurrence: null, startDate: null })).toBe(
    "following"
  );
});
