/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { ChecklistItem } from "@kompose/api/routers/task/contract";
import {
  getTaskUpdateScopeDecision,
  haveTaskCoreFieldsChanged,
} from "./task-recurrence";

const stretch = { done: false, text: "Stretch" };
const shower = { done: true, text: "Shower" };

/** What saving `next` over a repeating task with [stretch, shower] does. */
function saving(next: ChecklistItem[]) {
  const task = {
    description: null,
    dueDate: null,
    durationMinutes: 30,
    startDate: null,
    startTime: null,
    title: "Morning",
  };
  return getTaskUpdateScopeDecision({
    hasCoreFieldChanges: haveTaskCoreFieldsChanged({
      next: { ...task, checklist: next },
      previous: { ...task, checklist: [stretch, shower] },
    }),
    isRecurring: true,
    isSeriesMaster: false,
    nextRecurrence: null,
    nextTagIds: [],
    previousRecurrence: null,
    previousTagIds: [],
  });
}

test("ticking or unticking items of a repeating task applies to this occurrence and asks nothing", () => {
  expect(
    saving([
      { ...stretch, done: true },
      { ...shower, done: false },
    ])
  ).toEqual({ action: "apply", scope: "this" });
});

test("a repeating task asks how far a checklist's new text, order or number of items goes", () => {
  const asks = { action: "prompt", defaultScope: "this" } as const;
  expect(saving([{ ...stretch, text: "Yoga" }, shower])).toEqual(asks);
  expect(saving([shower, stretch])).toEqual(asks);
  expect(saving([stretch])).toEqual(asks);
  expect(saving([stretch, shower, { ...stretch, text: "Coffee" }])).toEqual(
    asks
  );
});
