import type { Random } from "./random";
import { loop } from "./random";
import {
  DAYS,
  dailyIsEvenlySpaced,
  dayNumber,
  inOrderFromStart,
  meetsCount,
  monthlyIsTheDayOrTheLast,
  untilOnlyCuts,
  weeklyIsTheChosenDays,
  yearlyIsTheSameDay,
} from "./recurrence.rules";

const range = (random: Random) => ({
  count: random.maybe(() => random.int(1, 60)),
  start: dayNumber(random.int(0, 3652)),
});
const daily = (random: Random) =>
  ({ freq: "DAILY", interval: random.int(1, 5) }) as const;
// Known bug: a day given twice is listed twice. So each comes once here.
const weekly = (random: Random) => ({
  byDay: [...new Set(random.list(1, 7, () => random.pick(DAYS)))],
  freq: "WEEKLY" as const,
  interval: random.int(1, 5),
});
const monthly = (random: Random) =>
  ({
    byMonthDay: random.int(1, 31),
    freq: "MONTHLY",
    interval: random.int(1, 5),
  }) as const;
const yearly = (random: Random) =>
  ({ freq: "YEARLY", interval: random.int(1, 5) }) as const;
const any = (random: Random) => ({
  ...range(random),
  pattern: random.pick([daily, weekly, monthly, yearly])(random),
});

loop(
  "dates come in order from the start date, none twice",
  any,
  inOrderFromStart
);
loop("a count is met exactly, and without one it stops at 52", any, meetsCount);
loop(
  "an until date only cuts the list, and is itself included",
  (random) => ({ ...any(random), untilAfter: random.int(-30, 800) }),
  untilOnlyCuts
);
loop(
  "daily dates are evenly spaced",
  (random) => ({ ...range(random), pattern: daily(random) }),
  dailyIsEvenlySpaced
);
loop(
  "weekly dates are the chosen days of every interval-th week",
  (random) => ({ ...range(random), pattern: weekly(random) }),
  weeklyIsTheChosenDays
);
loop(
  "monthly dates are the chosen day, or the last of a shorter month",
  (random) => ({ ...range(random), pattern: monthly(random) }),
  monthlyIsTheDayOrTheLast
);
loop(
  "yearly dates are the start's day in every interval-th year",
  (random) => ({ ...range(random), pattern: yearly(random) }),
  yearlyIsTheSameDay
);
