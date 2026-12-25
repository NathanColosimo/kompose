// On its own, without the hook that ticks tasks: every page can show an undo
// notice, and that hook would bring all of the app's task code along.

export const SLIDE_MS = 110;
/** Longer than a change takes to reach the list, also on a slow phone. */
const CHANGE_MS = 500;

export const listRows = () => [
  ...document.querySelectorAll<HTMLElement>("[data-list-row]"),
];

export const isStill = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export const rowPlaces = () =>
  new Map(listRows().map((row) => [row, row.getBoundingClientRect()]));

let slides: Animation[] = [];

/**
 * Slides every row and heading to its new place from where it was. One that's
 * in another section now has no old place, and fades in: it's a new element.
 */
export function slideFrom(places: ReadonlyMap<HTMLElement, DOMRect>) {
  // A row still on its way would be measured there, not where it comes to rest.
  for (const slide of slides) {
    slide.cancel();
  }
  slides = [];
  // All read before the first one moves, or each would lay out the list again.
  const moves = listRows().map((row) => ({
    from: places.get(row),
    row,
    to: row.getBoundingClientRect().top,
  }));
  if (isStill()) {
    return moves;
  }
  for (const { from, row, to } of moves) {
    if (!from) {
      // Not from the start, when the next row still lies where it goes.
      row.animate({ opacity: [0, 0, 1], offset: [0, 0.4, 1] }, SLIDE_MS);
    } else if (from.top !== to) {
      slides.push(
        row.animate(
          { transform: [`translateY(${from.top - to}px)`, "none"] },
          { duration: SLIDE_MS, easing: "ease-out" }
        )
      );
    }
  }
  return moves;
}

let awaited: MutationObserver | undefined;
/** One for every call, as a list takes the same listener only once. */
const stop = () => awaited?.disconnect();

/**
 * Slides the rows to where the list's next change puts them. CSS can bring a
 * row in, but in Today the same one also leaves Done.
 */
export function slideNextChange() {
  const places = rowPlaces();
  const [row] = places.keys();
  const list = row?.closest("[data-slot=sidebar-content]");
  if (list) {
    // Called once React has changed the list, before that's drawn.
    const changes = new MutationObserver(() => {
      // A change inside a row can come first, and moves none.
      if (slideFrom(places).some(({ from, to }) => from?.top !== to)) {
        changes.disconnect();
      }
    });
    // Several tasks changed at once each ask for it.
    stop();
    awaited = changes;
    changes.observe(list, { childList: true, subtree: true });
    // A change to something else leaves the list as it is, and a tick its row.
    list.addEventListener("scroll", stop, { once: true });
    setTimeout(() => changes.disconnect(), CHANGE_MS);
  }
}
