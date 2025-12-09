import { Temporal } from "temporal-polyfill";

/** Null when it isn't a day: any app can open a `kompose://` link. */
export function dayFromLink(
  text: string | undefined
): Temporal.PlainDate | null {
  try {
    return text ? Temporal.PlainDate.from(text) : null;
  } catch {
    return null;
  }
}

export function timeFromLink(
  text: string | undefined
): Temporal.PlainTime | null {
  try {
    return text ? Temporal.PlainTime.from(text) : null;
  } catch {
    return null;
  }
}
