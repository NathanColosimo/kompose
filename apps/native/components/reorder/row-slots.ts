export interface Slots {
  /**
   * The other rows' middles, stacked without the dragged one: a tall row and
   * a short one can't then swap back and forth under a still finger.
   */
  middles: number[];
  /** The dragged row's top edge in each place it can take, the first place first. */
  tops: number[];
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
  while (slot < middles.length && (middles[slot] ?? 0) < top) {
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
 * them. The rest stay put, a row that joined after the drag began too.
 */
export function inDragOrder<Row>(
  rows: readonly Row[],
  order: readonly string[],
  idOf: (row: Row) => string | null
): Row[] {
  const byId = new Map<string, Row>();
  for (const row of rows) {
    const id = idOf(row);
    if (id !== null) {
      byId.set(id, row);
    }
  }
  const dragged = order.flatMap((id) => byId.get(id) ?? []);
  const places = new Set(order);
  let next = 0;
  return rows.map((row) => {
    const id = idOf(row);
    if (id === null || !places.has(id)) {
      return row;
    }
    next += 1;
    return dragged[next - 1] ?? row;
  });
}
