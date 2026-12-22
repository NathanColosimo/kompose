/** The finger that's down now won't click when it lifts. */
export function preventClick() {
  const lifted = new AbortController();
  for (const end of ["touchend", "touchcancel"]) {
    document.addEventListener(
      end,
      (event) => {
        event.preventDefault();
        lifted.abort();
      },
      { capture: true, signal: lifted.signal }
    );
  }
}
