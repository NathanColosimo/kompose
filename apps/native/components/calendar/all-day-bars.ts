import { MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";

/** An all-day bar's height, before the text scale. */
export const ALL_DAY_BAR_PT = 20;
const ALL_DAY_GAP_PT = 4;
export const ALL_DAY_MORE_PT = 14;

/** `rows` is the most any day in view needs (`AllDayLayout.rows`); `scale` is the text scale. */
export function allDayRowHeight(rows: number, scale: number): number {
  const bars = Math.min(rows, MAX_ALL_DAY_LANES);
  const lines =
    bars * ALL_DAY_BAR_PT * scale +
    (rows > MAX_ALL_DAY_LANES ? ALL_DAY_MORE_PT * scale : 0);
  const gaps =
    Math.max(0, bars - 1 + (rows > MAX_ALL_DAY_LANES ? 1 : 0)) * ALL_DAY_GAP_PT;
  return Math.max(28, 2 * ALL_DAY_GAP_PT + lines + gaps);
}

export function allDayBarTop(lane: number, scale: number): number {
  return ALL_DAY_GAP_PT + lane * (ALL_DAY_BAR_PT * scale + ALL_DAY_GAP_PT);
}
