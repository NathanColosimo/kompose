/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { ChecklistItem } from "@kompose/api/routers/task/contract";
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

/** What saving `next` over a repeating task with [stretch, shower] does. */
const saving = (checklist: ChecklistItem[]) =>
  scopeToAsk(
    { checklist: [stretch, shower], seriesMasterId: "series" },
    { checklist }
  );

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
