import { Temporal } from "temporal-polyfill";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  Object.getPrototypeOf(value) === Object.prototype;

/**
 * What a refetch left unchanged keeps the object it had, so nothing reading
 * it draws again. TanStack's own `replaceEqualDeep` does this for plain JSON
 * only: it takes every Temporal value as changed, and with it the row that
 * holds one.
 */
export function keepUnchanged(old: unknown, next: unknown): unknown {
  if (old === next) {
    return old;
  }
  if (Array.isArray(old) && Array.isArray(next)) {
    const items = next.map((item, index) => keepUnchanged(old[index], item));
    return old.length === items.length &&
      items.every((item, index) => item === old[index])
      ? old
      : items;
  }
  if (isRecord(old) && isRecord(next)) {
    const keys = Object.keys(next);
    const kept: Record<string, unknown> = {};
    let same = Object.keys(old).length === keys.length;
    for (const key of keys) {
      kept[key] = keepUnchanged(old[key], next[key]);
      same &&= Object.hasOwn(old, key) && kept[key] === old[key];
    }
    return same ? old : kept;
  }
  return (old instanceof Temporal.Instant &&
    next instanceof Temporal.Instant &&
    old.equals(next)) ||
    (old instanceof Temporal.PlainDate &&
      next instanceof Temporal.PlainDate &&
      old.equals(next)) ||
    (old instanceof Temporal.PlainTime &&
      next instanceof Temporal.PlainTime &&
      old.equals(next))
    ? old
    : next;
}
