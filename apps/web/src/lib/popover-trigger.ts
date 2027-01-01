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

/** Whether a press or the focus outside an editor is in a question about it. */
export const isInQuestion = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[role="alertdialog"]') !== null;

/**
 * Whether a key or the focus is in the command bar, which opens over an editor.
 * By where it is: a pick closes the bar before the editor hears of its key.
 */
export const isInCommandBar = (target: EventTarget | null) =>
  target instanceof Element && target.closest("[data-command-bar]") !== null;

/** Scrolls an item that a search opened into view, unless its start is there. */
export function bringIntoView(item: HTMLElement | null) {
  let list = item?.parentElement;
  while (list && getComputedStyle(list).overflowY !== "auto") {
    list = list.parentElement;
  }
  if (!(item && list)) {
    return;
  }
  // `DaysView` may still have to move its hours for a higher all-day row, and the
  // item with them.
  list.dispatchEvent(new Event("openingitem"));
  const view = list.getBoundingClientRect();
  const { height, top } = item.getBoundingClientRect();
  if (top < view.top || top + Math.min(height, 40) > view.bottom) {
    item.scrollIntoView({ block: height > view.height ? "start" : "center" });
  }
}
