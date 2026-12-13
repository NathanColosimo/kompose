/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  checklistProgress,
  oneLine,
  readChecklist,
  sameItems,
  withoutItem,
  writeChecklist,
  writtenItems,
} from "./checklist";

const flights = { done: false, text: "Book flights" };
const passport = { done: true, text: "Renew passport" };

test("reads the task items the text starts with as the checklist", () => {
  expect(
    readChecklist(
      "- [ ] Book flights\n- [x] Renew passport\n\nLisbon in March.\nAsk Sam about hotels."
    )
  ).toEqual({
    items: [flights, passport],
    notes: "Lisbon in March.\nAsk Sam about hotels.",
  });
});

test("notes with no task items are all notes", () => {
  const notes = "Lisbon in March.\n\n- bring an adapter\n[ ] not an item";
  expect(readChecklist(notes)).toEqual({ items: [], notes });
  expect(writeChecklist([], notes)).toBe(notes);
});

test("writes the items first, then a blank line, then the notes", () => {
  expect(writeChecklist([flights, passport], "Lisbon in March.")).toBe(
    "- [ ] Book flights\n- [x] Renew passport\n\nLisbon in March."
  );
  expect(writeChecklist([flights], "")).toBe("- [ ] Book flights");
});

test("items and notes read back as they were written", () => {
  const cases = [
    { items: [flights, passport], notes: "" },
    { items: [flights], notes: "One line" },
    // What a notes field holds while a new line is being typed.
    { items: [flights], notes: "One line\n" },
    { items: [flights], notes: "\nStarts with a blank line" },
    { items: [flights], notes: "\n" },
    // What an item's field holds while a word is being typed.
    { items: [{ done: false, text: "Book " }], notes: "" },
    { items: [{ done: true, text: " leading space" }], notes: "x" },
    { items: [], notes: "" },
    { items: [], notes: "\nStarts with a blank line" },
    // A task item typed in the notes is the notes', letter by letter.
    { items: [flights], notes: "- [ ] P" },
    { items: [flights], notes: "Pack:\n- [ ] Socks" },
    { items: [], notes: "- [ ] P" },
    { items: [], notes: "\n- [x] Socks\nand shoes" },
  ];
  for (const { items, notes } of cases) {
    expect(readChecklist(writeChecklist(items, notes))).toEqual({
      items,
      notes,
    });
  }
});

test("reads items from the web marked with * or X, or set in", () => {
  expect(
    readChecklist("* [X] Renew passport\n  - [ ] Book flights\nBefore March.")
  ).toEqual({ items: [passport, flights], notes: "Before March." });
});

test("reads a checklist saved with Windows line breaks, notes and all", () => {
  expect(
    readChecklist(
      "- [ ] Book flights\r\n- [x] Renew passport\r\n\r\nLisbon.\r\nAsk Sam."
    )
  ).toEqual({ items: [flights, passport], notes: "Lisbon.\nAsk Sam." });
});

test("a task item under other notes is part of the notes", () => {
  const notes = "Before the trip:\n- [ ] Book flights";
  expect(readChecklist(notes)).toEqual({ items: [], notes });
  expect(readChecklist(`- [x] Renew passport\n\n${notes}`)).toEqual({
    items: [passport],
    notes,
  });
});

test("a box with no text, or with no space after it, stays in the notes", () => {
  const notes = "- [ ] \n- [ ]\n-[ ] Book flights\n- [y] Book flights";
  expect(readChecklist(notes)).toEqual({ items: [], notes });
});

test("progress counts the ticked items, and is null with no checklist", () => {
  expect(checklistProgress("- [ ] a\n- [x] b\n- [x] c\n\nnotes")).toEqual({
    done: 2,
    total: 3,
  });
  expect(checklistProgress("Just notes")).toBeNull();
  expect(checklistProgress(null)).toBeNull();
});

test("items written in another order take their lines with them, tick and all", () => {
  const { items, notes } = readChecklist(
    "- [ ] Book flights\n- [x] Renew passport\n- [ ] Pack\n\nLisbon in March."
  );
  const inOrder = (...texts: string[]) =>
    texts.flatMap((text) => items.filter((item) => item.text === text));
  expect(
    writeChecklist(inOrder("Renew passport", "Book flights", "Pack"), notes)
  ).toBe(
    "- [x] Renew passport\n- [ ] Book flights\n- [ ] Pack\n\nLisbon in March."
  );
  expect(
    writeChecklist(inOrder("Renew passport", "Pack", "Book flights"), notes)
  ).toBe(
    "- [x] Renew passport\n- [ ] Pack\n- [ ] Book flights\n\nLisbon in March."
  );
});

test("an editor writes the item being added, and not a row whose text was cleared", () => {
  const cleared = { done: true, text: "  " };
  expect(writtenItems([flights, cleared], "Pack")).toEqual([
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
  expect(sameItems([flights, passport], [flights, passport])).toBe(true);
  expect(sameItems([flights, passport], [passport, flights])).toBe(false);
  expect(sameItems([flights], [{ ...flights, done: true }])).toBe(false);
  expect(sameItems([flights], [])).toBe(false);
});

test("an item made a subtask leaves the saved notes, and the rest stays", () => {
  const saved =
    "- [x] Call Alex\n- [ ] Call Alex\n- [ ] Print rubric\n\nKeep MLA format.";
  expect(withoutItem(saved, { done: false, text: "Call Alex" })).toBe(
    "- [x] Call Alex\n- [ ] Print rubric\n\nKeep MLA format."
  );
  // Ticked only in the unsaved draft: still the saved item.
  expect(withoutItem(saved, { done: true, text: "Print rubric" })).toBe(
    "- [x] Call Alex\n- [ ] Call Alex\n\nKeep MLA format."
  );
  // Added or reworded in a draft that was never saved: nothing to take out.
  expect(withoutItem(saved, { done: false, text: "Call Sam" })).toBeNull();
});
