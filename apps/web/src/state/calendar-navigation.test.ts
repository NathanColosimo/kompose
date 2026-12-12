/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
  currentDateAtom,
  visibleDaysCountAtom,
} from "@kompose/state/atoms/current-date";
import { createStore } from "jotai";
import { Temporal } from "temporal-polyfill";
import { turnPageAtom, visibleDaysAtom } from "./calendar-navigation";
import { dashboardViewportWidthAtom } from "./sidebar";

const date = Temporal.PlainDate.from;

function storeShowing(count: number, viewportWidth: number) {
  const store = createStore();
  store.set(dashboardViewportWidthAtom, viewportWidth);
  store.set(currentDateAtom, date("2026-12-09"));
  store.set(visibleDaysCountAtom, count);
  return store;
}

describe("calendar navigation", () => {
  test("a page turns by the days shown when the window has room for fewer than chosen", () => {
    // 900px with the task panel open fits three day columns.
    const store = storeShowing(5, 900);
    expect(store.get(visibleDaysAtom).map(String)).toEqual([
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    store.set(turnPageAtom, 1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-12");
    store.set(turnPageAtom, -1);
    expect(store.get(currentDateAtom).toString()).toBe("2026-12-09");
  });
});
