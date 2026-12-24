/** To either side of the middle one, which follows a strip at rest. */
const PLACES = 50;

/**
 * What a phone's strip snaps to: empty places that stay as pages come and go.
 * If it snapped to the pages, one drawn under the finger or added in mid-glide
 * would have Chromium return to the page before, and the swipe would be lost.
 */
export function StripPlaces({ restSlot }: { restSlot: number }) {
  const middle = Math.round(restSlot / PLACES) * PLACES;
  return Array.from({ length: 2 * PLACES + 1 }, (_, index) => {
    const place = middle - PLACES + index;
    return (
      <div
        className="phone:absolute phone:inset-y-0 phone:w-[var(--page-step,100%)] phone:snap-start phone:snap-always"
        key={place}
        style={{ left: `calc(${place} * var(--page-step, 100%))` }}
      />
    );
  });
}
