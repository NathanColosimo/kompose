import { Temporal } from "temporal-polyfill";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  Object.getPrototypeOf(value) === Object.prototype;

const idOf = (item: unknown) => (isRecord(item) ? item.id : undefined);

const isSameTime = (old: unknown, next: unknown) =>
  (old instanceof Temporal.Instant &&
    next instanceof Temporal.Instant &&
    old.equals(next)) ||
  (old instanceof Temporal.PlainDate &&
    next instanceof Temporal.PlainDate &&
    old.equals(next)) ||
  (old instanceof Temporal.PlainTime &&
    next instanceof Temporal.PlainTime &&
    old.equals(next));

/**
 * What a refetch left unchanged keeps the object it had, so nothing reading
 * it draws again. TanStack's own `replaceEqualDeep` does this for plain JSON
 * only: it takes every Temporal value as changed, and with it the row that
 * holds one. It also compares lists by position, where a row added at the
 * front changes every row after it.
 */
export function keepUnchanged(old: unknown, next: unknown): unknown {
  if (old === next) {
    return old;
  }
  if (Array.isArray(old) && Array.isArray(next)) {
    const oldById = new Map(old.map((item: unknown) => [idOf(item), item]));
    const items = next.map((item: unknown, index) => {
      const id = idOf(item);
      return keepUnchanged(
        id === undefined ? old[index] : oldById.get(id),
        item
      );
    });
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
  return isSameTime(old, next) ? old : next;
}
