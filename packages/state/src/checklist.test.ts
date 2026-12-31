/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  oneLine,
  sameItems,
  savesAtOnce,
  showWhileSaving,
  taskSteps,
  writtenItems,
} from "./checklist";

const flights = { done: false, text: "Book flights" };
const passport = { done: true, text: "Renew passport" };

test("steps count checklist items and subtasks together, and are null with neither", () => {
  const task = { checklist: [flights, passport] };
  expect(taskSteps(task, { done: 1, total: 4 })).toEqual({ done: 2, total: 6 });
  expect(taskSteps(task)).toEqual({ done: 1, total: 2 });
  expect(taskSteps({ checklist: [] })).toBeNull();
});

test("an editor writes the item being added, and not a row whose text was cleared", () => {
  const cleared = { done: true, text: "  " };
  expect(writtenItems([flights, cleared], "Pack ")).toEqual([
    flights,
    { done: false, text: "Pack" },
  ]);
  expect(writtenItems([flights], " ")).toEqual([flights]);
});

test("pasted line breaks in an item become spaces", () => {
  expect(oneLine("  Book\n  flights\r\nto Lisbon")).toBe(
    "Book flights to Lisbon"
  );
});

test("the same items are the same text, ticks and order", () => {
  expect(
    sameItems([flights, passport], [{ ...flights }, { ...passport }])
  ).toBe(true);
  expect(sameItems([flights], [{ ...flights, text: "Book hotel" }])).toBe(
    false
  );
  expect(sameItems([flights, passport], [passport, flights])).toBe(false);
  expect(sameItems([flights], [{ ...flights, done: true }])).toBe(false);
  expect(sameItems([flights], [])).toBe(false);
});

test("a tick saves at once unless other items are unsaved, and a repeating task's new order waits for Save", () => {
  const task = { checklist: [flights, passport], seriesMasterId: null };
  const repeating = { ...task, seriesMasterId: "first" };
  const ticked = [{ ...flights, done: true }, passport];
  const moved = [passport, flights];

  expect(savesAtOnce(task, task.checklist, ticked)).toBe(true);
  expect(savesAtOnce(task, task.checklist, moved)).toBe(true);
  expect(savesAtOnce(repeating, task.checklist, ticked)).toBe(true);
  expect(savesAtOnce(repeating, task.checklist, moved)).toBe(false);

  const pack = { done: false, text: "Pack" };
  expect(savesAtOnce(task, [...task.checklist, pack], [...ticked, pack])).toBe(
    false
  );
});

test("a refused save of the checklist loses no word, and an answered one leaves no edit", async () => {
  const typed = [{ ...flights, text: "Book two flights" }, passport];
  const pack = { done: false, text: "Pack" };
  let edits: { checklist?: typeof typed; title?: string };
  // The passport is made a subtask over a typed word, which goes with it.
  async function makeSubtask(isSaved: boolean, meanwhile?: typeof typed) {
    edits = { checklist: typed, title: "Trip" };
    const write = Promise.withResolvers<void>();
    showWhileSaving(
      (update) => {
        edits = update(edits);
      },
      {
        before: typed,
        item: passport,
        sent: typed.slice(0, 1),
        write: write.promise,
      }
    );
    expect(edits.checklist).toEqual(typed.slice(0, 1));
    edits = { ...edits, ...(meanwhile && { checklist: meanwhile }) };
    if (isSaved) {
      write.resolve();
    } else {
      write.reject(new Error("Refused"));
    }
    await write.promise.catch(() => undefined);
    return edits;
  }

  expect(await makeSubtask(true)).toEqual({ title: "Trip" });
  expect(await makeSubtask(false)).toEqual({ checklist: typed, title: "Trip" });
  expect(await makeSubtask(true, [pack])).toEqual({
    checklist: [pack],
    title: "Trip",
  });
  expect(await makeSubtask(false, [pack])).toEqual({
    checklist: [pack, passport],
    title: "Trip",
  });
});
