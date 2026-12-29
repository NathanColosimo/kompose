import { Temporal } from "temporal-polyfill";

/** The fields and tag IDs dismissed in the composer before opening its page. */
export function withoutParam(without: ReadonlySet<string>) {
  return without.size > 0 ? { without: [...without].join(",") } : {};
}

export function withoutFromLink(text: string | undefined) {
  return new Set(text?.split(","));
}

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
