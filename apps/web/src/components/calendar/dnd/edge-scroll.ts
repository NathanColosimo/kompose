import { edgeScrollSpeed, isHeadedTo } from "@kompose/state/edge-scroll";

/** Longest step one frame takes, so a frame late after a hidden tab doesn't jump. */
const MAX_FRAME_MS = 100;

/**
 * Scrolls the hours grid while a drag (a block, its edge, or a sidebar
 * task) is held over it near its top or bottom edge, at the phone's speeds,
 * once the pointer has moved toward that edge from `startY`. Vertical
 * only: the days don't turn mid-drag. The target slot needs nothing here:
 * dnd-kit re-runs collisions as the grid scrolls under a hovered column
 * (its `onDragMove`), and the drop saves the slot the preview shows.
 * Returns the function that stops it.
 */
export function startEdgeScroll(startY: number): () => void {
  // The hours grid's scroller (days-view.tsx); none in the agenda or month.
  const scroller = document.querySelector<HTMLElement>("[data-hours-scroller]");
  if (!scroller) {
    return () => undefined;
  }
  let pointer: { x: number; y: number } | null = null;
  const follow = (event: PointerEvent) => {
    pointer = { x: event.clientX, y: event.clientY };
  };
  let last = performance.now();
  // The part of a pixel not yet scrolled; scrollTop may keep whole pixels.
  let carry = 0;
  const tick = (now: number) => {
    const ms = Math.min(now - last, MAX_FRAME_MS);
    last = now;
    const rect = scroller.getBoundingClientRect();
    const speed =
      pointer && pointer.x >= rect.left && pointer.x <= rect.right
        ? edgeScrollSpeed({ bottom: rect.bottom, top: rect.top, y: pointer.y })
        : 0;
    if (pointer && isHeadedTo(speed, pointer.y - startY)) {
      const step = (speed * ms) / 1000 + carry;
      const whole = Math.trunc(step);
      carry = step - whole;
      scroller.scrollTop += whole;
    } else {
      carry = 0;
    }
    frame = requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  window.addEventListener("pointermove", follow);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", follow);
  };
}
