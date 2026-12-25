import { edgeScrollSpeed, isHeadedTo } from "@kompose/state/edge-scroll";

/** Longest step one frame takes, so a frame late after a hidden tab doesn't jump. */
const MAX_FRAME_MS = 100;
/**
 * How long it speeds up for. At the phone's speeds from the start, the hour
 * you're aiming at near an edge is gone before you see it move.
 */
const SPEEDS_UP_MS = 1500;

/**
 * Scrolls the hours grid while a drag (a block, its edge, or a sidebar
 * task) is held over it near its top or bottom edge, up to the phone's speeds,
 * once the pointer has moved toward that edge. Vertical
 * only: the days don't turn mid-drag. The target slot needs nothing here:
 * dnd-kit re-runs collisions as the grid scrolls under a hovered column
 * (its `onDragMove`), and the drop saves the slot the preview shows.
 * Returns the function that stops it.
 */
export function startEdgeScroll(
  startY: number,
  canDropAllDay: boolean
): () => void {
  // The hours grid's scroller (days-view.tsx); none in the agenda or month.
  const scroller = document.querySelector<HTMLElement>("[data-hours-scroller]");
  if (!scroller) {
    return () => undefined;
  }
  let pointer: { x: number; y: number } | null = null;
  // A bar starts above the grid. It can head back up after entering the hours.
  let minY = startY;
  let maxY = startY;
  const follow = (event: PointerEvent) => {
    minY = Math.min(minY, event.clientY);
    maxY = Math.max(maxY, event.clientY);
    pointer = { x: event.clientX, y: event.clientY };
  };
  let last = performance.now();
  // The part of a pixel not yet scrolled; scrollTop may keep whole pixels.
  let carry = 0;
  let scrolledFor = 0;
  const tick = (now: number) => {
    const ms = Math.min(now - last, MAX_FRAME_MS);
    last = now;
    const rect = scroller.getBoundingClientRect();
    const speed =
      pointer &&
      (!canDropAllDay || pointer.y >= rect.top) &&
      pointer.x >= rect.left &&
      pointer.x <= rect.right
        ? edgeScrollSpeed({ bottom: rect.bottom, top: rect.top, y: pointer.y })
        : 0;
    if (pointer && isHeadedTo(speed, pointer.y - (speed < 0 ? maxY : minY))) {
      scrolledFor = Math.min(scrolledFor + ms, SPEEDS_UP_MS);
      const step = (((speed * scrolledFor) / SPEEDS_UP_MS) * ms) / 1000 + carry;
      const whole = Math.trunc(step);
      carry = step - whole;
      scroller.scrollTop += whole;
    } else {
      carry = 0;
      scrolledFor = 0;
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

/** Between a dropped block and the notice under it. */
const NOTICE_GAP = 8;

/**
 * Scrolls the hours just as far as the block a finger dropped is under a
 * notice at the bottom. Not `scrollIntoView`, which would also scroll up to a
 * long block's start.
 */
export function clearHeldBlock() {
  // The first is the latest, on its way up to where the list of them ends.
  const notice = document.querySelector<HTMLElement>(
    '[data-sonner-toast][data-y-position="bottom"]'
  );
  const block = document.querySelector("[data-held]");
  const scroller = block?.closest("[data-hours-scroller]");
  if (!(notice?.parentElement && block && scroller)) {
    return;
  }
  const { bottom, top } = block.getBoundingClientRect();
  // It went back out of sight, as its save was refused.
  if (top >= scroller.getBoundingClientRect().bottom) {
    return;
  }
  const noticeTop =
    notice.parentElement.getBoundingClientRect().bottom - notice.offsetHeight;
  const covered = bottom + NOTICE_GAP - noticeTop;
  if (covered > 0) {
    scroller.scrollBy({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      top: covered,
    });
  }
}
