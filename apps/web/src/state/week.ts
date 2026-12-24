import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

/** The choice in Settings: 1 is Monday, 7 Sunday. "auto" is the browser's. */
export const chosenFirstDayAtom = atomWithStorage<"auto" | 1 | 6 | 7>(
  "first-day-of-week",
  "auto",
  undefined,
  { getOnInit: true }
);

/** Where the browser's language is spoken. Older browsers can't tell: Sunday. */
export function localFirstDay(): number {
  return new Intl.Locale(navigator.language).getWeekInfo?.().firstDay ?? 7;
}

/** The day weeks start on, for `weekOf`. */
export const firstDayAtom = atom((get) => {
  const chosen = get(chosenFirstDayAtom);
  return chosen === "auto" ? localFirstDay() : chosen;
});
