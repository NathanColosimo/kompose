import { MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";

/** An all-day bar's height, before the text scale. */
export const ALL_DAY_BAR_PT = 20;
const ALL_DAY_GAP_PT = 4;

/** `rows` is the most any day in view needs (`AllDayLayout.rows`); `scale` is the text scale. */
export function allDayRowHeight(rows: number, scale: number): number {
  // The last line is a third bar or "+N more".
  const lines = Math.min(rows, MAX_ALL_DAY_LANES + 1);
  return Math.max(28, allDayBarTop(lines, scale));
}

export function allDayBarTop(lane: number, scale: number): number {
  return ALL_DAY_GAP_PT + lane * (ALL_DAY_BAR_PT * scale + ALL_DAY_GAP_PT);
}
