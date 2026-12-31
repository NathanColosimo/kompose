/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { ChecklistItem } from "@kompose/api/routers/task/contract";
import { scopeToAsk } from "./task-recurrence";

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
