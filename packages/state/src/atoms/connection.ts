import { atom } from "jotai";
import type { Temporal } from "temporal-polyfill";
import { formatClockTimeWithPeriod } from "../temporal-utils";
import { timezoneAtom, todayPlainDateAtom } from "./current-date";

/**
 * Set once the server has been out of reach for a few seconds, whichever
 * side that's on, with the last time everything on screen was up to date
 * (null if it never was since the app opened). `useRealtimeSync` writes it.
 */
export const lostConnectionAtom = atom<{
  upToDateAt: Temporal.Instant | null;
} | null>(null);

/**
 * What to say about it: "Can't connect" and "as of 9:41 AM", or the date once
 * that's another day.
 */
export const lostConnectionTextAtom = atom((get) => {
  const lost = get(lostConnectionAtom);
  if (!lost) {
    return null;
  }
  const problem = "Can't connect";
  const at = lost.upToDateAt?.toZonedDateTimeISO(get(timezoneAtom));
  if (!at) {
    return { asOf: null, problem };
  }
  const day = at.toPlainDate();
  const time = day.equals(get(todayPlainDateAtom))
    ? formatClockTimeWithPeriod(at)
    : day.toLocaleString(undefined, { day: "numeric", month: "short" });
  return { asOf: `as of ${time}`, problem };
});
