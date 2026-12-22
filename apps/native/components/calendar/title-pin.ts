/** A stretch of a block, in points from its top. */
export interface Span {
  bottom: number;
  top: number;
}

/** The stretches of a block `height` tall that none of `covers` lies over. */
export function clearSpans(height: number, covers: Span[]): Span[] {
  const clear: Span[] = [];
  let top = 0;
  for (const cover of [...covers].sort((a, b) => a.top - b.top)) {
    if (cover.top > top) {
      clear.push({ bottom: cover.top, top });
    }
    top = Math.max(top, cover.bottom);
  }
  return top < height ? [...clear, { bottom: height, top }] : clear;
}

/**
 * Where pinned text is drawn, in points down its block: in the first clear
 * span with `textHeight` of room left below `visibleTop`, at the span's top
 * or at `visibleTop` if that is lower. Else 0, the text's own place.
 * `spans` are the block's stretches that nothing is drawn over, top first,
 * and `visibleTop` the top edge of the screen's part of the grid, from the
 * block's top.
 */
export function pinnedTextTop(
  visibleTop: number,
  spans: Span[],
  textHeight: number
): number {
  "worklet";
  // Its top is on screen: its text was fitted to what shows of it there.
  if (visibleTop <= 0) {
    return 0;
  }
  for (const span of spans) {
    const top = Math.max(span.top, visibleTop);
    if (span.bottom - top >= textHeight) {
      return top;
    }
  }
  return 0;
}

/** Null for text in its own place (0), which was fitted to its block when it was drawn. */
export function pinnedTextRoom(top: number, spans: Span[]): number | null {
  "worklet";
  const span = spans.find((clear) => top >= clear.top && top < clear.bottom);
  return top === 0 || !span ? null : span.bottom - top;
}
