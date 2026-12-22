/** The finger that's down now won't click when it lifts. */
export function preventClick() {
  const lifted = new AbortController();
  for (const end of ["touchend", "touchcancel"]) {
    document.addEventListener(
      end,
      (event) => {
        // Not once it scrolls: that never clicks.
        if (event.cancelable) {
          event.preventDefault();
        }
        lifted.abort();
      },
      { capture: true, signal: lifted.signal }
    );
  }
}

/**
 * For what closes as a finger lands outside it, a menu or a select: the tap's
 * click would press what was under it.
 */
export function preventClickOutside({
  detail: { originalEvent },
}: CustomEvent<{ originalEvent: PointerEvent }>) {
  if (originalEvent.pointerType === "touch") {
    preventClick();
  }
}
