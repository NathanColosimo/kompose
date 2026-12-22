"use client";

import { useMemo, useState } from "react";
import { itemKey } from "../agenda-rows";
import type { DayItem, ItemsByDay } from "../day-items";
import { dayItemsInOrder } from "../day-items";

/**
 * Each item under its day and, for one that has moved to another, on its own:
 * its first day's part.
 */
function rowsByKey(items: ItemsByDay) {
  const rows = new Map<string, DayItem>();
  const days = Object.values(items).flatMap((byDay) => [...byDay.keys()]);
  for (const day of [...new Set(days)].sort()) {
    for (const row of dayItemsInOrder(day, items)) {
      const key = itemKey(row);
      rows.set(`${day} ${key}`, row);
      if (!rows.has(key)) {
        rows.set(key, row);
      }
    }
  }
  return rows;
}

/**
 * A list's items for the web, where an editor is part of its row and would
 * leave with it when another device moves the item. `pin` them while one is
 * open: each row stays in its `placed` spot, and shows its item as it is now
 * (`latest`).
 */
export function useSteadyItems(items: ItemsByDay) {
  // Another editor can open while this one waits for a save.
  const [pins, setPins] = useState<{ items: ItemsByDay }[]>([]);
  const placed = pins[0]?.items ?? items;
  const pin = () => {
    const held = { items: placed };
    setPins((current) => [...current, held]);
    return () => setPins((current) => current.filter((each) => each !== held));
  };
  const rows = useMemo(
    () => (placed === items ? null : rowsByKey(items)),
    [items, placed]
  );
  const latest = (row: DayItem, day: { toString: () => string }) =>
    rows?.get(`${day} ${itemKey(row)}`) ?? rows?.get(itemKey(row)) ?? row;
  return { latest, pin, placed };
}
