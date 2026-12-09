/** A stretch of the time grid, in points from midnight. */
interface Span {
  bottom: number;
  top: number;
}

/**
 * Where a tapped slot's chooser goes. `forms` are the shapes it can take,
 * most wanted first, each with its height (the gap to the slot included)
 * and the blocks of the days it would be drawn over. The answer is the
 * first form, and for it the first of above and below the slot, where the
 * whole of it is in view and covers no block. When every place covers one,
 * the last form goes on the first side in view: it is gone at the next
 * touch, so for that moment it covers a block rather than the slot.
 */
export function chooserBarPlace({
  forms,
  slot,
  visible,
}: {
  forms: { blocks: Span[]; height: number }[];
  slot: Span;
  /** The part of the grid on screen. */
  visible: Span;
}): { form: number; side: "above" | "below" } {
  const sidesInView = (height: number) =>
    [
      { bottom: slot.top, side: "above" as const, top: slot.top - height },
      {
        bottom: slot.bottom + height,
        side: "below" as const,
        top: slot.bottom,
      },
    ].filter((bar) => bar.top >= visible.top && bar.bottom <= visible.bottom);
  for (const [form, { blocks, height }] of forms.entries()) {
    const clear = sidesInView(height).find((bar) =>
      blocks.every(
        (block) => block.bottom <= bar.top || block.top >= bar.bottom
      )
    );
    if (clear) {
      return { form, side: clear.side };
    }
  }
  const last = forms.length - 1;
  return {
    form: last,
    side: sidesInView(forms[last]?.height ?? 0)[0]?.side ?? "below",
  };
}

/** A block's title line on the grid: its top, and its left and right edges. */
export interface TitleSpot {
  left: number;
  right: number;
  top: number;
}

/** A title line's height, with the block's top padding (points). */
const TITLE_LINE_PT = 20;

/**
 * Whether a drop slot's label goes above the slot (else under it). Above
 * where there is room for it (`roomAbove`), unless there it would cover a
 * block's title and under the slot it wouldn't: just above the slot, it
 * covered "Design review" while a task was held at 3:15 beside it.
 */
export function dropLabelAbove({
  height,
  left,
  roomAbove,
  slot,
  titles,
  width,
}: {
  /** The label's height. */
  height: number;
  /** The label's left edge and width. */
  left: number;
  /** Whether the grid has room above the slot for the label. */
  roomAbove: boolean;
  slot: Span;
  titles: TitleSpot[];
  width: number;
}): boolean {
  const covers = (top: number) =>
    titles.some(
      (title) =>
        title.left < left + width &&
        title.right > left &&
        title.top < top + height &&
        title.top + TITLE_LINE_PT > top
    );
  if (!roomAbove) {
    return false;
  }
  return !covers(slot.top - height) || covers(slot.bottom);
}
