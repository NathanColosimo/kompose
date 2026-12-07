import type { TaskSelectDecoded } from "./contract";

/**
 * A task's place in a list ordered by hand is its key: a string of these
 * digits, read as the digits of a fraction, and the smaller key sorts
 * first. A key never ends in the zero digit, so comparing two keys as plain
 * strings (by code unit, never by a locale) compares the fractions.
 *
 * The first eight digits count milliseconds back from the far future, so
 * the key of a later time is smaller, and a task that has never been moved
 * sorts by when it was created without having a key stored. Digits after
 * the eighth are what fitting a task between two others adds.
 * See documents/task-order.md.
 */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;
const TIME_DIGITS = 8;
const LAST_TIME = BASE ** TIME_DIGITS - 1;

/** A key as `tasks.update` takes it: at least one digit, the last not zero. */
export const SORT_KEY_PATTERN = /^[0-9A-Za-z]*[1-9A-Za-z]$/u;
const ZEROS_AT_END = /0+$/u;

const digitAt = (key: string, index: number) =>
  index < key.length ? DIGITS.indexOf(key.charAt(index)) : 0;

/** The key of a moment, in milliseconds since 1970: later moments sort first. */
export function keyAt(ms: number): string {
  let rest = LAST_TIME - Math.floor(ms);
  let key = "";
  for (let digit = 0; digit < TIME_DIGITS; digit += 1) {
    key = DIGITS.charAt(rest % BASE) + key;
    rest = Math.floor(rest / BASE);
  }
  return key.replace(ZEROS_AT_END, "");
}

/** The moment a key's first eight digits stand for. */
function timeOf(key: string): number {
  let counted = 0;
  for (let digit = 0; digit < TIME_DIGITS; digit += 1) {
    counted = counted * BASE + digitAt(key, digit);
  }
  return LAST_TIME - counted;
}

/** A key between two others, `above` the smaller, about halfway. */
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

/**
 * The key that sorts after `above` and before `below`, the keys of the rows
 * a task is put between; null where it is put at an end.
 *
 * At the top the key is the time `now`, so a task made later still lands
 * above it, as every new task does. At the bottom it is a millisecond older
 * than the last. Neither grows; a key between two others is a digit longer
 * about every sixth time a task is put in the same gap.
 */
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
  // the task takes it too, and the three sort by ID until one is moved.
  return above === below ? above : midpoint(above, below);
}

type OrderedTask = Pick<TaskSelectDecoded, "createdAt" | "id" | "sortKey">;

/** The key a task sorts by: its own, or the time it was created. */
const orderKey = (task: OrderedTask) =>
  task.sortKey ?? keyAt(task.createdAt.epochMilliseconds);

function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

/**
 * `tasks` in the order a list ordered by hand shows them. Every such list
 * reads this, on the phone and the web, so they agree.
 */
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

/**
 * The key to save on the task at `from` so that it sorts at `to` among
 * `tasks`, which are in order. `to` counts the rows without it.
 */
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
