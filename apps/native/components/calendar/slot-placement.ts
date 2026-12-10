/** A stretch of the time grid, in points from midnight. */
interface Span {
  bottom: number;
  top: number;
}

export function chooserBarPlace({
  barHeight,
  forms,
  slot,
  visible,
}: {
  /** The bar's height, with the gap between it and the slot. */
  barHeight: number;
  forms: Span[][];
  slot: Span;
  /** The part of the grid on screen. */
  visible: Span;
}): { form: number; side: "above" | "below" } | null {
  const sides = [
    { bottom: slot.top, side: "above" as const, top: slot.top - barHeight },
    {
      bottom: slot.bottom + barHeight,
      side: "below" as const,
      top: slot.bottom,
    },
  ].filter((bar) => bar.top >= visible.top && bar.bottom <= visible.bottom);
  for (const [form, blocks] of forms.entries()) {
    const clear = sides.find((bar) =>
      blocks.every(
        (block) => block.bottom <= bar.top || block.top >= bar.bottom
      )
    );
    if (clear) {
      return { form, side: clear.side };
    }
  }
  return null;
}
