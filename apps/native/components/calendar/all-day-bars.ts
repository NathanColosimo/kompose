import { MAX_ALL_DAY_LANES } from "@kompose/state/all-day-bars";
import type { ItemsByDay } from "@kompose/state/day-items";
import type { DayPager } from "./day-strip";

export function allDayRowLabel(
  days: Pick<DayPager["days"][number], "key" | "inView">[],
  { allDay, allDayTasks }: Pick<ItemsByDay, "allDay" | "allDayTasks">
) {
  const visible = days.filter((day) => day.inView);
  if (!visible.some((day) => allDayTasks.has(day.key))) {
    return "All day";
  }
  return visible.some((day) => allDay.has(day.key))
    ? "All day\n+ tasks"
    : "Tasks";
}

/** An all-day bar's height, before the text scale. */
export const ALL_DAY_BAR_PT = 20;
const ALL_DAY_GAP_PT = 4;
export const ALL_DAY_MORE_PT = 14;

/** `rows` is this slot's lane count, zero when empty. `scale` is the text scale. */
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

/** Same edges as timed cards, inside their 1pt ring. */
export function barInsets(gutter: number) {
  return { left: 1, right: gutter + 2 };
}

/** A block from the hours or tray previews in the first lane. */
export function carriedBarFrame(
  spanWidth: number,
  gutter: number,
  scale: number
) {
  const { left, right } = barInsets(gutter);
  return {
    height: ALL_DAY_BAR_PT * scale,
    left,
    top: allDayBarTop(0, scale),
    width: spanWidth - left - right,
  };
}
