export interface Slots {
  /**
   * The other rows' middles, stacked without the dragged one: a tall row and
   * a short one can't then swap back and forth under a still finger.
   */
  middles: number[];
  /** The dragged row's top edge at each slot, from 0 through middles.length. */
  tops: [number, ...number[]];
}

/** `others` are the other rows' heights, in order, stacked from `top`. */
export function slotsAmong(others: number[], top: number): Slots {
  const slots: Slots = { middles: [], tops: [top] };
  let edge = top;
  for (const height of others) {
    slots.middles.push(edge + height / 2);
    edge += height;
    slots.tops.push(edge);
  }
  return slots;
}

export function slotAt(middles: number[], top: number): number {
  "worklet";
  let slot = 0;
  while (slot < middles.length && (middles[slot] ?? top) < top) {
    slot += 1;
  }
  return slot;
}

export function movedTo<Row>(rows: readonly Row[], from: number, to: number) {
  const moved = rows.filter((_, index) => index !== from);
  moved.splice(to, 0, ...rows.slice(from, from + 1));
  return moved;
}

/**
 * `rows` with those in `order` in that order, in the places they hold between
 * them. A row that joined after the drag began stays put.
 */
export function inDragOrder<Row>(
  rows: readonly Row[],
  order: readonly string[],
  idOf: (row: Row) => string
): Row[] {
  const byId = new Map(rows.map((row) => [idOf(row), row]));
  const dragged = order.flatMap((id) => byId.get(id) ?? []);
  const places = new Set(order);
  let next = 0;
  return rows.map((row) => {
    if (!places.has(idOf(row))) {
      return row;
    }
    next += 1;
    return dragged[next - 1] ?? row;
  });
}
