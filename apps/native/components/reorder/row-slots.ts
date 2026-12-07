/**
 * Where the rows of a list go while one of them is dragged to a new place.
 * The rows are stacked, each as tall as it is, and only the dragged row
 * changes place, so every answer comes from the heights of the others in
 * their order.
 */
export interface Slots {
  /**
   * The dragged row takes the place after as many of the other rows as have
   * their middle above its top edge. The middles are those of the others
   * stacked without it, so its place depends only on where it is held, and
   * a tall row and a short one can't swap back and forth.
   */
  middles: number[];
  /** The dragged row's top edge in each place it can take, the first place first. */
  tops: number[];
}

/**
 * The places a dragged row can take among `others`, the heights of the
 * other rows in order, in a stack that starts at `top`.
 */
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

/** The place of a dragged row whose top edge is at `top`, counted from 0. */
export function slotAt(middles: number[], top: number): number {
  "worklet";
  let slot = 0;
  while (slot < middles.length && (middles[slot] ?? 0) < top) {
    slot += 1;
  }
  return slot;
}

/** `rows` with the one at `from` taken out and put back at `to`. */
export function movedTo<Row>(rows: readonly Row[], from: number, to: number) {
  const moved = rows.filter((_, index) => index !== from);
  moved.splice(to, 0, ...rows.slice(from, from + 1));
  return moved;
}

/**
 * `rows` with those a drag is reordering in the drag's `order`. They keep
 * the places they have between them; rows the drag isn't about stay put,
 * and so does one that joined the list after the drag began.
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
