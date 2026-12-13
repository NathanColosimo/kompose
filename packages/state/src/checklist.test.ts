/// <reference types="bun" />

import { expect, test } from "bun:test";
import {
  checklistProgress,
  oneLine,
  readChecklist,
  sameItems,
  savedDescription,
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

test("adding an item writes the notes back as they were", () => {
  const cases = [
    {
      items: [flights],
      description: "- [ ] Book flights\n\n\n\nLisbon in March.\n\n\n",
      notes: "\n\nLisbon in March.\n\n\n",
    },
    {
      items: [flights],
      description: "- [ ] Book flights\nLisbon in March.",
      notes: "Lisbon in March.",
    },
    { items: [flights], description: "- [ ] Book flights\n\n", notes: "" },
    {
      items: [],
      description: "\n\nLisbon in March.\n",
      notes: "\n\nLisbon in March.\n",
    },
    {
      items: [],
      description: "\n\n- [ ] Book flights\n\nLisbon in March.",
      notes: "\n- [ ] Book flights\n\nLisbon in March.",
    },
    {
      items: [],
      description: "Pack:\n- [ ] Socks\n\n- [x] Shoes",
      notes: "Pack:\n- [ ] Socks\n\n- [x] Shoes",
    },
    // Items from elsewhere, marked with * or X, or set in.
    {
      items: [passport, flights],
      description: "* [X] Renew passport\n  - [ ] Book flights\nBefore March.",
      notes: "Before March.",
    },
    // Windows line breaks are read, and the notes keep their text.
    {
      items: [flights, passport],
      description:
        "- [ ] Book flights\r\n- [x] Renew passport\r\n\r\nLisbon.\r\nAsk Sam.",
      notes: "Lisbon.\nAsk Sam.",
    },
  ];
  const pack = { done: false, text: "Pack" };
  for (const { description, items, notes } of cases) {
    expect(readChecklist(description)).toEqual({ items, notes });
    expect(readChecklist(writeChecklist([...items, pack], notes))).toEqual({
      items: [...items, pack],
      notes,
    });
  }
});

test("notes typed like a checklist become the checklist on save, when there is none", () => {
  const typed = writeChecklist([], "- [ ] Call Sam\nBring the forms");
  expect(readChecklist(typed).items).toEqual([]);
  expect(readChecklist(savedDescription(typed) ?? "")).toEqual({
    items: [{ done: false, text: "Call Sam" }],
    notes: "Bring the forms",
  });
  const underItems = writeChecklist([flights], "- [ ] Call Sam");
  expect(savedDescription(underItems)).toBe(underItems);
  expect(savedDescription(" \n\n")).toBeNull();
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
