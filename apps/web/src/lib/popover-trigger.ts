/**
 * Gives the focus back to what opened a popover, as Radix does, but without
 * scrolling to it, and not when a click has already put it somewhere else.
 */
export function returnFocus(event: Event, trigger: HTMLElement | null) {
  event.preventDefault();
  if (document.activeElement === document.body) {
    trigger?.focus({ preventScroll: true });
  }
}

/** Scrolls an item that a search opened into view, unless its start is there. */
export function bringIntoView(item: HTMLElement | null) {
  let list = item?.parentElement;
  while (list && getComputedStyle(list).overflowY !== "auto") {
    list = list.parentElement;
  }
  if (!(item && list)) {
    return;
  }
  const view = list.getBoundingClientRect();
  const { height, top } = item.getBoundingClientRect();
  if (top < view.top || top + Math.min(height, 40) > view.bottom) {
    item.scrollIntoView({ block: height > view.height ? "start" : "center" });
    // Its own scroll event comes a frame later. By then `DaysView` may have put
    // the hours back.
    list.dispatchEvent(new Event("scrolledtoitem"));
  }
}
