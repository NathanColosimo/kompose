/** A stretch of a block, in points from its top. */
export interface Span {
  bottom: number;
  top: number;
}

/**
 * The stretches of a block `height` points tall that nothing is drawn over,
 * top first. `covers` are the blocks drawn over it, from its top.
 */
export function clearSpans(height: number, covers: Span[]): Span[] {
  const spans: Span[] = [];
  let top = 0;
  for (const cover of [...covers].sort((a, b) => a.top - b.top)) {
    if (cover.top > top) {
      spans.push({ bottom: Math.min(cover.top, height), top });
    }
    top = Math.max(top, cover.bottom);
  }
  if (top < height) {
    spans.push({ bottom: height, top });
  }
  return spans;
}

/**
 * How far down a block its text is drawn, so that its title stays in view
 * while the block's top is scrolled away: at the top of the first clear
 * span with `textHeight` of room left on screen. 0, the text's own place,
 * when the top is on screen or no span has the room. `visibleTop` is the
 * top edge of the screen's part of the grid, from the block's top.
 */
export function pinnedTextTop(
  visibleTop: number,
  spans: Span[],
  textHeight: number
): number {
  "worklet";
  for (const span of spans) {
    const top = Math.max(span.top, visibleTop);
    if (span.bottom - top >= textHeight) {
      return top;
    }
  }
  return 0;
}

/**
 * The room a block's text has from `top`, where `pinnedTextTop` put it, to
 * the end of the clear span it is in. Null for text in its own place (0),
 * which was fitted to its block when it was drawn.
 */
export function pinnedTextRoom(top: number, spans: Span[]): number | null {
  "worklet";
  const span = spans.find((clear) => top >= clear.top && top < clear.bottom);
  return top === 0 || !span ? null : span.bottom - top;
}
