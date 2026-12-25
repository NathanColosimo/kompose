/// <reference types="bun" />

import { expect, test } from "bun:test";
import { createStore } from "jotai";
import { sidebarLeftViewSelectionAtom } from "./sidebar";
import {
  extendTaskSelectionAtom,
  keepListedSelectedAtom,
  selectedTaskIdsAtom,
  toggleTaskSelectedAtom,
} from "./task-selection";

const rows = ["a", "b", "c", "d", "e"];

test("Shift extends from the task last selected, and back", () => {
  const store = createStore();
  const extendTo = (to: string) =>
    store.set(extendTaskSelectionAtom, { from: "b", rows, to });
  const selected = () => [...store.get(selectedTaskIdsAtom)].sort().join("");

  extendTo("d");
  expect(selected()).toBe("bcd");
  extendTo("c");
  expect(selected()).toBe("bc");
  extendTo("a");
  expect(selected()).toBe("ab");

  store.set(toggleTaskSelectedAtom, "e");
  extendTo("d");
  expect(selected()).toBe("abde");
});

test("another list starts with nothing selected, and so does coming back", () => {
  const store = createStore();
  store.set(selectedTaskIdsAtom, rows);
  store.set(sidebarLeftViewSelectionAtom, { id: "today", type: "base" });
  expect(store.get(selectedTaskIdsAtom).size).toBe(0);
  store.set(sidebarLeftViewSelectionAtom, { id: "inbox", type: "base" });
  expect(store.get(selectedTaskIdsAtom).size).toBe(0);
});

test("a task that leaves the list is no longer selected", () => {
  const store = createStore();
  store.set(selectedTaskIdsAtom, ["b", "d"]);
  store.set(keepListedSelectedAtom, ["a", "b", "c"]);
  expect([...store.get(selectedTaskIdsAtom)]).toEqual(["b"]);
});
