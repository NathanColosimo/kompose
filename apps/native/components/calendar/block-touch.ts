const MIN_TOUCH_PT = 32;

interface TouchArea {
  /** The block's bottom edge, in points from midnight. */
  bottom: number;
  id: string;
  top: number;
}

/**
 * By block ID. A block it overlaps in time is no neighbour: the slop of a
 * short block drawn over a long one stays inside the long one.
 */
export function touchSlops(
  blocks: TouchArea[]
): Map<string, { bottom: number; top: number }> {
  const isShort = (block: TouchArea) => block.bottom - block.top < MIN_TOUCH_PT;
  const slops = new Map<string, { bottom: number; top: number }>();
  for (const block of blocks.filter(isShort)) {
    const room = (gapTo: (other: TouchArea) => number) =>
      Math.min(
        ...blocks
          .map((other) => ({ gap: gapTo(other), other }))
          .filter(({ gap }) => gap >= 0)
          .map(({ gap, other }) => (isShort(other) ? gap / 2 : gap))
      );
    const above = room((other) => block.top - other.bottom);
    const below = room((other) => other.top - block.bottom);
    const need = MIN_TOUCH_PT - (block.bottom - block.top);
    const bottom = Math.min(need - Math.min(need / 2, above), below);
    slops.set(block.id, { bottom, top: Math.min(need - bottom, above) });
  }
  return slops;
}
