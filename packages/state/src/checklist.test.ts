/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  oneLine,
  sameItems,
  savesAtOnce,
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
