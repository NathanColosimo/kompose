import { Temporal } from "temporal-polyfill";

const MORNING = Temporal.PlainTime.from("09:00");

/**
 * "c" creates at the next half hour today (9:30:40 creates at 10:00),
 * or 9 AM tomorrow once today has no half hour left. When today isn't
 * shown, use 9 AM on the first visible day, even in a past week.
 */
export function keyboardCreateStart({
  length,
  now,
  visibleDays,
}: {
  /** How long the new event runs, for where it ends. */
  length: Temporal.Duration;
  now: Temporal.ZonedDateTime;
  visibleDays: Temporal.PlainDate[];
}): Temporal.ZonedDateTime {
  const today = now.toPlainDate();
  const morningOf = (day: Temporal.PlainDate) =>
    day.toZonedDateTime({ plainTime: MORNING, timeZone: now.timeZoneId });
  if (!visibleDays.some((day) => day.equals(today))) {
    return morningOf(visibleDays[0] ?? today);
  }
  let next = now.round({
    roundingIncrement: 30,
    roundingMode: "ceil",
    smallestUnit: "minute",
  });
  // Both endpoints must round-trip through wall time alone, even if a
  // switch to the Task tab drops the offset. When clocks fall back, 1:10
  // in either 1 AM creates at 2:00. A 1:30 start could end in the second 1 AM.
  while (!(roundTrips(next) && roundTrips(next.add(length)))) {
    next = next.add({ minutes: 30 });
  }
  // Today is over: tomorrow at 9 AM, even if the view has to move there.
  return next.toPlainDate().equals(today)
    ? next
    : morningOf(today.add({ days: 1 }));
}

/** Without an offset, a repeated wall time resolves to its first occurrence. */
function roundTrips(time: Temporal.ZonedDateTime): boolean {
  return time.toPlainDateTime().toZonedDateTime(time.timeZoneId).equals(time);
}
