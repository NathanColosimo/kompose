"use client";

import { useMemo, useState } from "react";
import { currentItems, itemKey } from "../agenda-rows";
import type { DayItem, ItemsByDay } from "../day-items";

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
  const live = useMemo(
    () => (placed === items ? null : currentItems(items)),
    [items, placed]
  );
  const latest = (row: DayItem, day: { toString: () => string }) =>
    live?.(itemKey(row), day.toString()) ?? row;
  return { latest, pin, placed };
}
