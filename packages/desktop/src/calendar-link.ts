import { Temporal } from "temporal-polyfill";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;

export function linkedDay(dates: string[]) {
  const [value] = dates;
  if (!(dates.length === 1 && value && ISO_DAY.test(value))) {
    return null;
  }
  try {
    return Temporal.PlainDate.from(value);
  } catch {
    return null;
  }
}
