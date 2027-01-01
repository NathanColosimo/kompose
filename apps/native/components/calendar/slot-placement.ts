/** A stretch of the time grid, in points from midnight. */
interface Span {
  bottom: number;
  top: number;
}

interface ChooserForm {
  blocks: Span[];
  height: number;
}

/**
 * `forms` are the shapes the chooser can take, most wanted first, each with
 * its height (the gap to the slot included) and the blocks of the days it
 * would be drawn over. When every place covers a block, the last form goes
 * on the first side in view: it covers a block rather than the slot.
 */
export function chooserBarPlace({
  forms,
  slot,
  visible,
}: {
  forms: readonly [ChooserForm, ...ChooserForm[]];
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
  const last = forms.at(-1) ?? forms[0];
  return {
    form: forms.length - 1,
    side: sidesInView(last.height)[0]?.side ?? "below",
  };
}
