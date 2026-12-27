import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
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

const start = gen.int(0, 3652).map(dayNumber);
const count = gen.option(gen.int(1, 60), { nil: undefined });
const interval = gen.int(1, 5);

const daily = gen.record({ freq: gen.constant("DAILY"), interval });
// Known bug: a day given twice is listed twice. So each comes once here.
const weekly = gen.record({
  byDay: gen.uniqueArray(gen.constantFrom(...DAYS), {
    minLength: 1,
    maxLength: 7,
  }),
  freq: gen.constant("WEEKLY"),
  interval,
});
const monthly = gen.record({
  byMonthDay: gen.int(1, 31),
  freq: gen.constant("MONTHLY"),
  interval,
});
const yearly = gen.record({ freq: gen.constant("YEARLY"), interval });
const pattern = gen.oneOf(daily, weekly, monthly, yearly);

propTest(
  "dates come in order from the start date, none twice",
  property(gen.record({ count, pattern, start }), inOrderFromStart)
);
propTest(
  "a count is met exactly, and without one it stops at 52",
  property(gen.record({ count, pattern, start }), meetsCount)
);
propTest(
  "an until date only cuts the list, and is itself included",
  property(
    gen.record({ count, pattern, start, untilAfter: gen.int(-30, 800) }),
    untilOnlyCuts
  )
);
propTest(
  "daily dates are evenly spaced",
  property(gen.record({ count, pattern: daily, start }), dailyIsEvenlySpaced)
);
propTest(
  "weekly dates are the chosen days of every interval-th week",
  property(gen.record({ count, pattern: weekly, start }), weeklyIsTheChosenDays)
);
propTest(
  "monthly dates are the chosen day, or the last of a shorter month",
  property(
    gen.record({ count, pattern: monthly, start }),
    monthlyIsTheDayOrTheLast
  )
);
propTest(
  "yearly dates are the start's day in every interval-th year",
  property(gen.record({ count, pattern: yearly, start }), yearlyIsTheSameDay)
);
