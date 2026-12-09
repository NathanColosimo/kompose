import type { Temporal } from "temporal-polyfill";

/** The hour the grid opens at. */
const DEFAULT_SCROLL_HOUR = 7;
/** How far above an hour's line the grid stops, so its gutter label shows. */
export const HOUR_LABEL_CLEARANCE_PX = 10;

/**
 * Where the grid first scrolls to: 7 AM, a little above the hour so its
 * gutter label shows. In the workspace, when today is shown and 7 AM's
 * window leaves the now line out, the grid opens on it instead. Before
 * 7 AM, the hour before now is at the top (6 AM at 6:38, 5 AM at 6:10),
 * so the morning is in view rather than the night. Later in the day, the
 * now line is a third of the way down, as a desk calendar opened late
 * should be.
 */
export function firstScrollTop({
  days,
  first,
  hourHeight,
  isWorkspace,
  now,
  viewportHeight,
}: {
  days: number;
  first: Temporal.PlainDate;
  hourHeight: number;
  isWorkspace: boolean;
  now: Temporal.ZonedDateTime;
  /** The grid's height on screen, under the days and the all-day row. */
  viewportHeight: number;
}) {
  const sevenAm = DEFAULT_SCROLL_HOUR * hourHeight - HOUR_LABEL_CLEARANCE_PX;
  if (!isWorkspace) {
    return sevenAm;
  }
  const fromFirst = first.until(now.toPlainDate()).days;
  const hours = now.hour + now.minute / 60;
  const nowTop = hours * hourHeight;
  if (fromFirst < 0 || fromFirst >= days) {
    return sevenAm;
  }
  if (nowTop < sevenAm + HOUR_LABEL_CLEARANCE_PX) {
    const hourBefore = Math.max(0, Math.floor(hours - 0.5));
    return Math.max(0, hourBefore * hourHeight - HOUR_LABEL_CLEARANCE_PX);
  }
  if (nowTop <= sevenAm + viewportHeight - hourHeight / 2) {
    return sevenAm;
  }
  return Math.max(
    0,
    Math.min(nowTop - viewportHeight / 3, 24 * hourHeight - viewportHeight)
  );
}
