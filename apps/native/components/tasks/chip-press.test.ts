import { expect, test } from "bun:test";
import type { ChipPress } from "@/components/tasks/chip-press";
import { isListHidden, touchChip } from "@/components/tasks/chip-press";

const LISTS = ["inbox", "today", "upcoming"];
const lift = (press: ChipPress) => ({ ...press, isLifted: true });
const place = (press: ChipPress) => ({ ...press, isPlaced: true });
const hidden = (press: ChipPress) =>
  LISTS.filter((list) => isListHidden(press, list));

test("the old list stays until the new one stands in its place", () => {
  const down = touchChip(null, "today", "inbox");
  expect(hidden(down)).toEqual(["today"]);
  expect(hidden(place(down))).toEqual(["today"]);
  // React can show it now without placing it first.
  expect(hidden(lift(down))).toEqual([]);
  expect(hidden(place(lift(down)))).toEqual(["inbox"]);
});

test("a second chip before React has shown the first one's list", () => {
  const swapped = place(lift(touchChip(null, "today", "inbox")));
  expect(hidden(touchChip(swapped, "upcoming", "inbox"))).toEqual([
    "inbox",
    "upcoming",
  ]);
  expect(hidden(touchChip(swapped, "inbox", "inbox"))).toEqual(["inbox"]);

  const waiting = lift(touchChip(null, "today", "inbox"));
  expect(hidden(touchChip(waiting, "upcoming", "inbox"))).toEqual(["upcoming"]);
  expect(hidden(touchChip(waiting, "inbox", "inbox"))).toEqual([]);
});

test("a second tap on the same chip doesn't hide its list again", () => {
  const swapped = place(lift(touchChip(null, "today", "inbox")));
  expect(hidden(touchChip(swapped, "today", "inbox"))).toEqual(["inbox"]);
});
