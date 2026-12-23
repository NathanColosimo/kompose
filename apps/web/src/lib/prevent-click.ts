/** The finger that's down won't click when it lifts. That ends the signal. */
export function preventClick() {
  const lifted = new AbortController();
  // A pen lifts without a touchend, and the next tap must click.
  document.addEventListener("pointerdown", () => lifted.abort(), {
    capture: true,
    signal: lifted.signal,
  });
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
  return lifted.signal;
}
