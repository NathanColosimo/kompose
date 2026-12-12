/**
 * When a held block or row scrolls what it is dragged over, on the phone,
 * the iPad and the web. The "worklet" directives let the phone run these
 * on the UI thread; elsewhere they are plain strings.
 */

/**
 * A held block scrolls the grid from this near its top or bottom edge, in
 * points (pixels on the web).
 */
export const EDGE_SCROLL_ZONE = 64;
/** The scroll's speed where the zone starts and at the edge itself, a second. */
const EDGE_SCROLL_SLOWEST = 90;
const EDGE_SCROLL_FASTEST = 600;

/**
 * In points (pixels) a second, negative toward the top. Slow where the
 * zone starts, so a block can be eased the last quarter hour, and fastest
 * at the edge and past it.
 */
export function edgeScrollSpeed({
  bottom,
  top,
  y,
}: {
  bottom: number;
  top: number;
  y: number;
}): number {
  "worklet";
  const into = Math.max(
    top + EDGE_SCROLL_ZONE - y,
    y - (bottom - EDGE_SCROLL_ZONE)
  );
  if (into <= 0) {
    return 0;
  }
  const depth = Math.min(into / EDGE_SCROLL_ZONE, 1);
  const speed =
    EDGE_SCROLL_SLOWEST +
    (EDGE_SCROLL_FASTEST - EDGE_SCROLL_SLOWEST) * depth * depth;
  return y < (top + bottom) / 2 ? -speed : speed;
}

/** A finger is headed to an edge once it has moved this far toward it. */
const TOWARD_EDGE = 12;

/**
 * `direction` is negative for up or left. A block taken near an edge and
 * held still neither scrolls nor pages: it has to be dragged toward the
 * edge first.
 */
export function isHeadedTo(direction: number, travel: number): boolean {
  "worklet";
  return direction !== 0 && travel * Math.sign(direction) >= TOWARD_EDGE;
}
