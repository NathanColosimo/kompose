import type { TaskSelectDecoded } from "./contract";

/**
 * A key is a string of these digits, read as the digits of a fraction. It
 * never ends in the zero digit, so comparing two keys as plain strings (by
 * code unit, never by a locale) compares the fractions. The first eight
 * digits count milliseconds back from the far future.
 */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;
const TIME_DIGITS = 8;
const LAST_TIME = BASE ** TIME_DIGITS - 1;

export const SORT_KEY_PATTERN = /^[0-9A-Za-z]*[1-9A-Za-z]$/u;
const ZEROS_AT_END = /0+$/u;

const digitAt = (key: string, index: number) =>
  index < key.length ? DIGITS.indexOf(key.charAt(index)) : 0;

/** `ms` since 1970. Later moments sort first. */
export function keyAt(ms: number): string {
  let rest = LAST_TIME - Math.floor(ms);
  let key = "";
  for (let digit = 0; digit < TIME_DIGITS; digit += 1) {
    key = DIGITS.charAt(rest % BASE) + key;
    rest = Math.floor(rest / BASE);
  }
  return key.replace(ZEROS_AT_END, "");
}

function timeOf(key: string): number {
  let counted = 0;
  for (let digit = 0; digit < TIME_DIGITS; digit += 1) {
    counted = counted * BASE + digitAt(key, digit);
  }
  return LAST_TIME - counted;
}

/** `above` is the smaller key. */
function midpoint(above: string, below: string): string {
  let shared = 0;
  while (digitAt(above, shared) === digitAt(below, shared)) {
    shared += 1;
  }
  const head = below.slice(0, shared);
  const low = digitAt(above, shared);
  const high = digitAt(below, shared);
  if (high - low > 1) {
    return head + DIGITS.charAt(Math.floor((low + high) / 2));
  }
  if (below.length > shared + 1) {
    return below.slice(0, shared + 1);
  }
  // The two digits are neighbours and `below` ends here, so the key keeps
  // `above`'s digit and goes past the rest of `above`.
  let key = head + DIGITS.charAt(low);
  for (let index = shared + 1; ; index += 1) {
    const digit = digitAt(above, index);
    if (digit < BASE - 1) {
      return key + DIGITS.charAt(Math.ceil((digit + BASE) / 2));
    }
    key += DIGITS.charAt(digit);
  }
}

/** `above` and `below` are null where the task is put at an end. */
export function keyBetween({
  above,
  below,
  now,
}: {
  above: string | null;
  below: string | null;
  /** Milliseconds since 1970. */
  now: number;
}): string {
  if (above === null) {
    // A clock that is behind must not put the task under the first row.
    return keyAt(below === null ? now : Math.max(now, timeOf(below) + 1));
  }
  if (below === null) {
    return keyAt(timeOf(above) - 1);
  }
  // Two devices can give two tasks one key. Nothing fits between them, so
  // the task takes it too.
  return above === below ? above : midpoint(above, below);
}

type OrderedTask = Pick<TaskSelectDecoded, "createdAt" | "id" | "sortKey">;

const orderKey = (task: OrderedTask) =>
  task.sortKey ?? keyAt(task.createdAt.epochMilliseconds);

function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

export function inOrder<Task extends OrderedTask>(
  tasks: readonly Task[]
): Task[] {
  return tasks
    .map((task) => ({ key: orderKey(task), task }))
    .sort(
      (a, b) => compareText(a.key, b.key) || compareText(a.task.id, b.task.id)
    )
    .map(({ task }) => task);
}

/** `tasks` are in order. `to` counts the rows without the moved task. */
export function keyForMove(
  tasks: readonly OrderedTask[],
  { from, now, to }: { from: number; now: number; to: number }
): string {
  const others = tasks.filter((_, index) => index !== from);
  const above = others[to - 1];
  const below = others[to];
  return keyBetween({
    above: above ? orderKey(above) : null,
    below: below ? orderKey(below) : null,
    now,
  });
}
