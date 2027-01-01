import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import type { TaskRecurrence } from "../recurrence";
import { isClockOnly, readWhen, resolveWhen } from "../when";

const zoned = (text: string) => Temporal.ZonedDateTime.from(text);
// Tuesday 27 Oct 2026, 11:30 in New York.
const now = zoned("2026-10-27T11:30:00-04:00[America/New_York]");
// Friday 23 Oct 2026, 10:00 in New York.
const friday = zoned("2026-10-23T10:00:00-04:00[America/New_York]");

function read(text: string, at = now) {
  const when = resolveWhen(text, { now: at });
  return when
    ? [
        when.date.toString(),
        when.time?.toString().slice(0, 5) ?? null,
        when.end ? when.end.toPlainTime().toString().slice(0, 5) : null,
      ]
    : null;
}

type Case = [
  text: string,
  date: string,
  time: string | null,
  end?: string | null,
  reference?: Temporal.ZonedDateTime,
];
const casesAt = (reference: Temporal.ZonedDateTime, cases: Case[]): Case[] =>
  cases.map(([text, date, time, end]) => [text, date, time, end, reference]);

describe("resolveWhen", () => {
  const cases: Case[] = [
    // Days and times
    ["tmrw 3", "2026-10-28", "15:00"],
    ["next tue morning", "2026-11-03", "09:00"],
    ["tuesday", "2026-10-27", null],
    ["starting oct 20", "2027-10-20", null],
    ["next tuesday", "2026-11-03", null],
    ["monday week", "2026-11-09", null],
    ["friday after next", "2026-11-06", null],
    ["tuesday next week", "2026-11-03", null],
    ["wedensday eve", "2026-10-28", "18:00"],
    ["thrus nite", "2026-10-29", "20:00"],
    ["tonight", "2026-10-27", "20:00"],
    ["first thing tomorrow", "2026-10-28", "09:00"],
    ["this afternoon", "2026-10-27", "13:00"],
    ["tomorrow after lunch", "2026-10-28", "13:00"],
    // Dates
    ["November third", "2026-11-03", null],
    ["11/28/2026", "2026-11-28", null],
    ["11.03.26", "2026-03-11", null],
    ["2026-11-14", "2026-11-14", null],
    ["26-Oct-2026 14:00", "2026-10-26", "14:00"],
    ["the twenty-second of november", "2026-11-22", null],
    ["Wed 28 Oct 9am", "2026-10-28", "09:00"],
    ["last day of February 2028", "2028-02-29", null],
    ["first monday of next month", "2026-11-02", null],
    ["second friday 6pm", "2026-11-13", "18:00"],
    ["13th friday 6pm", "2026-11-13", "18:00"],
    ["last monday", "2026-11-30", null],
    ["first monday january 9am", "2027-01-04", "09:00"],
    ["last friday next month", "2026-11-27", null],
    // Clock times
    ["noonish", "2026-10-27", "12:00"],
    ["15:30h", "2026-10-27", "15:30"],
    ["ten to eight pm", "2026-10-27", "19:50"],
    ["quarter to 12am", "2026-10-27", "23:45"],
    ["half past 3", "2026-10-27", "15:30"],
    ["ten to midnight", "2026-10-27", "23:50"],
    ["ten to midnight friday", "2026-10-30", "23:50"],
    ["nine forty five", "2026-10-28", "09:45"],
    ["at 1530", "2026-10-27", "15:30"],
    ["Mon 07:00", "2026-11-02", "07:00"],
    ["at 10", "2026-10-28", "10:00"],
    ["midnight", "2026-10-28", "00:00"],
    // Ranges
    ["2-3pm", "2026-10-27", "14:00", "15:00"],
    ["11-1pm", "2026-10-28", "11:00", "13:00"],
    ["7-8am friday", "2026-10-30", "07:00", "08:00"],
    ["from 9 till noon", "2026-10-28", "09:00", "12:00"],
    ["six to 8pm", "2026-10-27", "18:00", "20:00"],
    ["from eleven to midnight", "2026-10-27", "23:00", "00:00"],
    // A common minute amount in words before a bare hour stays a relative
    // clock; digits before a later hour are a range.
    ["five to six", "2026-10-27", "17:55"],
    ["5 to 6", "2026-10-27", "17:00", "18:00"],
    ["10 to 4", "2026-10-27", "15:50"],
    ["five to six pm", "2026-10-27", "17:00", "18:00"],
    ["between 12 and 1:30", "2026-10-27", "12:00", "13:30"],
    // Days can't count down, so these are hours.
    ["9-5 nov 11", "2026-11-11", "09:00", "17:00"],
    ["9am to 5 november 11", "2026-11-11", "09:00", "17:00"],
    // Offsets and periods
    ["in a fortnight", "2026-11-10", null],
    ["a week from friday", "2026-11-06", null],
    ["in three-quarters of an hour", "2026-10-27", "12:15"],
    ["in half-an-hour", "2026-10-27", "12:00"],
    ["in 1½ hours", "2026-10-27", "13:00"],
    ["in 2 hours", "2026-10-27", "13:30"],
    ["in an hour and a half", "2026-10-27", "13:00"],
    ["the week after next", "2026-11-10", null],
    ["Friday week after next", "2026-11-13", null],
    ["eod", "2026-10-27", null],
    ["close of business friday", "2026-10-30", null],
    ["EOD tomorrow", "2026-10-28", null],
    ["end of the workweek", "2026-10-30", null],
    ["end of next quarter", "2027-03-31", null],
    ["last day of this quarter", "2026-12-31", null],
    ["end of month", "2026-10-31", null],
    ["this weekend", "2026-10-31", null],
    ["end of this weekend", "2026-11-01", null],
    ["early next week", "2026-11-02", null],
    ["mid-december", "2026-12-15", null],
    ["end of Q1", "2027-03-31", null],
    ["quarter end", "2026-12-31", null],
    // Holidays
    ["christmas eve", "2026-12-24", null],
    ["Labor Day at 9am", "2027-09-06", "09:00"],
    ["labor day weekend", "2027-09-04", null],
    ["boxing day", "2026-12-26", null],
    ["Cinco de Mayo", "2027-05-05", null],
    // Typos, plurals and possessives, "st"/"jr", a year, a Thursday's weekend
    ["thanksgivng", "2026-11-26", null],
    ["thanksgiving weekend", "2026-11-28", null],
    ["halloweeen", "2026-10-31", null],
    ["memorial dya", "2027-05-31", null],
    ["mothers day", "2027-05-09", null],
    ["presidents' day", "2027-02-15", null],
    ["st paddys day", "2027-03-17", null],
    ["martin luther king jr day", "2027-01-18", null],
    ["christmas eve 2027", "2027-12-24", null],
    // Time zones: abbreviations name the region, with its daylight saving.
    ["3pm Los Angeles time", "2026-10-27", "18:00"],
    ["nov 3 at 9am in taipei time", "2026-11-02", "20:00"],
    ["nov 3 at 8am in hong kong time", "2026-11-02", "19:00"],
    ["nov 3 at noon perth time", "2026-11-02", "23:00"],
    ["3pm PT", "2026-10-27", "18:00"],
    ["9am PST", "2026-10-27", "12:00"],
    // Words on Object.prototype are just words.
    ["tomorrow constructor", "2026-10-28", null],
    // The next leap day.
    ["leap day 2028", "2028-02-29", null],
    ["feb 29", "2028-02-29", null],
    ...casesAt(friday, [
      ["tomorrow", "2026-10-24", null],
      ["tomorrow at 4am", "2026-10-24", "04:00"],
      ["in two business days", "2026-10-27", null],
      ["two business days after friday", "2026-10-27", null],
      ["in 45 minutes", "2026-10-23", "10:45"],
      ["nov 1", "2026-11-01", null],
      ["thu 10/29", "2026-10-29", null],
      ["nov 3 2026", "2026-11-03", null],
      ["Nov 2, 10:00", "2026-11-02", "10:00"],
      ["saturday morning, nov 1", "2026-11-01", "09:00"],
      ["thurs a.m.", "2026-10-29", "09:00"],
      ["friday nights at 9", "2026-10-23", "21:00"],
      ["tomorrow at lunch", "2026-10-24", "12:00"],
      ["tuesday's 11am appointment", "2026-10-27", "11:00"],
      // Clock times
      ["9h30 tomorrow", "2026-10-24", "09:30"],
      ["tomorrow half nine", "2026-10-24", "09:30"],
      ["11/3 0630", "2026-11-03", "06:30"],
      ["at 2130", "2026-10-23", "21:30"],
      ["tonight about eight", "2026-10-23", "20:00"],
      ["tmrw 4ish", "2026-10-24", "16:00"],
      // A bare hour 1-7 is in the afternoon; 8-11 in the morning.
      ["4:30", "2026-10-23", "16:30"],
      ["in 2 days at 4", "2026-10-25", "16:00"],
      // Ranges
      ["3pm-5pm thursday", "2026-10-29", "15:00", "17:00"],
      ["tue 2-4", "2026-10-27", "14:00", "16:00"],
      ["12–2 tomorrow", "2026-10-24", "12:00", "14:00"],
      ["from 3 to 5", "2026-10-23", "15:00", "17:00"],
      // Zones
      ["14:00 UTC", "2026-10-23", "10:00"],
      // Shorthand and typos
      ["tomorow", "2026-10-24", null],
      ["thrusday morning", "2026-10-29", "09:00"],
      ["3p", "2026-10-23", "15:00"],
      ["next_tue", "2026-10-27", null],
      // Offsets and periods
      ["2 days after friday", "2026-10-25", null],
      ["day after tomorrow", "2026-10-25", null],
      ["eoq", "2026-12-31", null],
      ["eoy", "2026-12-31", null],
      ["november", "2026-11-01", null],
      ["this summer", "2027-06-21", null],
      ["this week", "2026-10-23", null],
      ["by the twenty-first", "2026-11-21", null],
      ["the fifth of next month", "2026-11-05", null],
      // Holidays
      ["new year's", "2027-01-01", null],
      ["new years eve", "2026-12-31", null],
      ["memorial day", "2027-05-31", null],
      ["easter", "2027-03-28", null],
      ["halloween", "2026-10-31", null],
      // Circumstances around the date are dropped.
      ["saturday's bridal trial", "2026-10-24", null],
      ["monday once the kiln's cool", "2026-10-26", null],
    ]),
    // Elapsed time across daylight saving changes.
    ...casesAt(zoned("2026-03-08T01:30:00-05:00[America/New_York]"), [
      ["in 1 hour", "2026-03-08", "03:30"],
    ]),
    ...casesAt(zoned("2026-11-01T01:30:00-04:00[America/New_York]"), [
      ["in 1 hour", "2026-11-01", "01:30"],
    ]),
    ...casesAt(zoned("2026-11-30T10:00:00-05:00[America/New_York]"), [
      ["the 31st", "2026-12-31", null],
      ["November 30 at eight in Los Angeles", "2026-11-30", "11:00"],
      ["Jan 1 at ten before 00:05", "2026-12-31", "23:55"],
      ["Dec 31 at ten past 23:55", "2027-01-01", "00:05"],
    ]),
    // After February in a leap year, the next leap day is 4 years on.
    ...casesAt(zoned("2028-03-05T10:00:00+01:00[Europe/Berlin]"), [
      ["feb 29", "2032-02-29", null],
    ]),
    // Calendar and clock formats across zones.
    ...casesAt(zoned("2026-12-31T16:45:00-08:00[America/Los_Angeles]"), [
      ["nine am central", "2027-01-01", "07:00"],
      ["730", "2026-12-31", "19:30"],
      ["0730", "2027-01-01", "07:30"],
    ]),
    ...casesAt(zoned("2027-02-28T21:00:00-06:00[America/Chicago]"), [
      ["Tuesday at 9 Eastern", "2027-03-02", "08:00"],
      ["4:30pm india time the thursday before diwali", "2027-10-28", "06:00"],
    ]),
    ...casesAt(friday, [
      ["15:00Z", "2026-10-23", "11:00"],
      ["december oh five", "2026-12-05", null],
    ]),
    ...casesAt(zoned("2027-04-30T18:10:00+09:00[Asia/Tokyo]"), [
      [
        "7am mountain time the Tuesday after Memorial Day",
        "2027-06-01",
        "22:00",
      ],
    ]),
    ...casesAt(zoned("2027-06-15T12:00:00+10:00[Australia/Sydney]"), [
      ["4pm on Lunar New Year’s Eve", "2028-01-25", "16:00"],
      ["11 on Thursday", "2027-06-17", "11:00"],
    ]),
    ...casesAt(zoned("2026-10-31T23:30:00-04:00[America/New_York]"), [
      ["03-12", "2027-03-12", null],
    ]),
    ...casesAt(zoned("2026-12-31T10:00:00-05:00[America/New_York]"), [
      ["the Monday before New Year's Day", "2027-12-27", null],
    ]),
    // Elapsed clock offsets.
    ["in a quarter of a fortnight", "2026-10-30", "23:30"],
    ["in 1½ to 2 hours", "2026-10-27", null],
    // The first day of a range, and never 2 to 3 PM today.
    ["in 2 to 3 days", "2026-10-29", null],
    ["in 2-3 weeks", "2026-11-10", null],
    ["2 or 3 days from now", "2026-10-29", null],
    ["in a week or two", "2026-11-03", null],
    ["2 or 3 hours from now", "2026-10-27", "14:30"],
    ["in 3.5 hrs", "2026-10-27", "15:00"],
    ["2h from now", "2026-10-27", "13:30"],
    // Dotted numbers in clock and date contexts.
    ["from 9.05 to 9.10", "2026-10-28", "09:05", "09:10"],
    ["tomorrow morning 7.05", "2026-10-28", "07:05"],
    ["tomorrow 7.05", "2026-10-28", "19:05"],
    ["Friday 9.05 at 10:00", "2026-10-30", "09:05"],
    ["9.05 ET", "2026-10-28", "09:05"],
    ["06.05", "2026-10-28", "06:05"],
    ["27.11", "2026-11-27", null],
    ["12.03.", "2027-03-12", null],
    ["on 12.03", "2027-03-12", null],
    ["02.12 at 7pm", "2026-12-02", "19:00"],
    ["tomorrow v1.2", "2026-10-28", null],
  ];
  const rows = cases.map(
    ([text, date, time, end, reference]) =>
      [text, date, time, end ?? null, reference ?? now] as const
  );
  test.each(rows)("%p", (text, date, time, end, reference) => {
    expect(read(text, reference)).toEqual([date, time, end]);
  });

  test.each([
    ["9-12 nov 11", now, "2026-11-09", "2026-11-12", "11:00:00"],
    ["dec 28 to 3 jan 27", now, "2026-12-28", "2027-01-03", null],
    ["tomorrow through friday", friday, "2026-10-24", "2026-10-30", null],
  ])("%p spans several days", (text, reference, start, last, time) => {
    const when = resolveWhen(text, { now: reference });
    expect(when?.date.toString()).toBe(start);
    expect(when?.lastDay?.toString()).toBe(last);
    expect(when?.time?.toString() ?? null).toBe(time);
    expect(when?.end).toBeNull();
  });

  test.each([
    "later this week",
    "after lunch",
    "before lunch",
    "the first frost",
    "bridal",
    "at once",
    "feb 30",
    "feb 29 2027",
    "the 31st of next month",
    "in 1.5 months",
    "in 15 or 20 minutes",
    "3.5 hrs",
    "at 9.60",
    "32.03",
  ])("%p names no date", (text) => {
    expect(read(text)).toBeNull();
  });
});

describe("repeats", () => {
  type Weekdays = Extract<TaskRecurrence, { freq: "WEEKLY" }>["byDay"];
  const weekly = (byDay: Weekdays, interval = 1) => ({
    byDay,
    freq: "WEEKLY" as const,
    interval,
  });
  const monthly = (byMonthDay: number, interval = 1) => ({
    byMonthDay,
    freq: "MONTHLY" as const,
    interval,
  });
  const daily = (interval = 1) => ({ freq: "DAILY" as const, interval });
  const yearly = { freq: "YEARLY", interval: 1 } as const;

  test.each([
    [
      "every weekday at 9",
      "2026-10-28",
      weekly(["MO", "TU", "WE", "TH", "FR"]),
    ],
    ["every other mon", "2026-11-02", weekly(["MO"], 2)],
    ["every M/F", "2026-10-30", weekly(["MO", "FR"])],
    ["1st of every month", "2026-11-01", monthly(1)],
    ["every single day", "2026-10-27", daily()],
    ["every third day starting today", "2026-10-27", daily(3)],
    ["once each quarter", "2026-10-27", monthly(27, 3)],
    ["every april 5th", "2027-04-05", yearly],
    ["every weekend on saturday mornings at 9am", "2026-10-31", weekly(["SA"])],
    ["mon wed fri 7am", "2026-10-28", weekly(["MO", "WE", "FR"])],
    ["monthly on the 15th", "2026-11-15", monthly(15)],
    ["monthly on friday", "2026-10-30", monthly(30)],
    ["every year on mar 3", "2027-03-03", yearly],
    ["every 2 quarters", "2026-10-27", monthly(27, 6)],
    ["every half hour", "2026-10-27", null],
    [
      "every tue until dec",
      "2026-10-27",
      { ...weekly(["TU"]), until: "2026-12-01" },
    ],
    ["every day for 2 weeks", "2026-10-27", { ...daily(), count: 14 }],
    [
      "every Sunday at 4 for the next 4 weeks",
      "2026-11-01",
      { ...weekly(["SU"]), count: 4 },
    ],
    ["every sunday starting next week", "2026-11-08", weekly(["SU"])],
    // The day after "starting" is the start, not a day it repeats on.
    ["every day starting monday", "2026-11-02", daily()],
    // A start that has just passed is this one, not next year's.
    ["every tuesday starting oct 20", "2026-10-27", weekly(["TU"])],
    ["every tuesday starting september", "2026-10-27", weekly(["TU"])],
    [
      "every other weekend starting oct 10",
      "2026-11-07",
      weekly(["SA", "SU"], 2),
    ],
    ["every other tue 6am starting oct 13", "2026-11-10", weekly(["TU"], 2)],
    ["every mon and wed starting oct 26", "2026-10-28", weekly(["MO", "WE"])],
    ["every wed and fri starting oct 29", "2026-10-30", weekly(["WE", "FR"])],
    ["every other tuesday at 9am", "2026-11-03", weekly(["TU"], 2)],
    ["every tuesday starting jul 20", "2027-07-20", weekly(["TU"])],
    ["every tuesday starting oct 20 2026", "2026-10-20", weekly(["TU"])],
    [
      "every friday from sep 4 until oct 9",
      "2027-09-10",
      { ...weekly(["FR"]), until: "2027-10-09" },
    ],
    ["fri 2pm every 2 weeks", "2026-10-30", weekly(["FR"], 2)],
    [
      "every evening this week",
      "2026-10-27",
      { ...daily(), until: "2026-11-01" },
    ],
    [
      "every morning next week",
      "2026-11-02",
      { ...daily(), until: "2026-11-08" },
    ],
    [
      "every fri this week",
      "2026-10-30",
      { ...weekly(["FR"]), until: "2026-11-01" },
    ],
    ["every fri next week", "2026-11-06", weekly(["FR"])],
    ["q2 weeks", "2026-10-27", weekly(["TU"], 2)],
    // "for" counts occurrences, not days.
    [
      "monthly on the 31st for 3 months",
      "2026-10-31",
      { ...monthly(31), count: 3 },
    ],
    [
      "every other monday and friday for 3 weeks",
      "2026-10-30",
      { ...weekly(["MO", "FR"], 2), count: 3 },
    ],
    ["yearly for 3 years", "2026-10-27", { ...yearly, count: 3 }],
  ] satisfies [string, string, TaskRecurrence | null][])(
    "%p",
    (text, date, recurrence) => {
      const when = resolveWhen(text, { now, repeating: true });
      expect(when?.date.toString()).toBe(date);
      expect(when?.recurrence).toEqual(recurrence);
    }
  );

  test("a leap-day repeat can start more than two years away", () => {
    const when = resolveWhen("every year on feb 29", {
      now: zoned("2025-01-01T10:00:00-05:00[America/New_York]"),
      repeating: true,
    });
    expect(when?.date.toString()).toBe("2028-02-29");
    expect(when?.recurrence).toEqual({ freq: "YEARLY", interval: 1 });
  });

  test("a repeat on the 31st stays on it after shorter months", () => {
    const when = resolveWhen("monthly starting jan 31", {
      now: zoned("2025-04-05T10:00:00-04:00[America/New_York]"),
      repeating: true,
    });
    expect(when?.date.toString()).toBe("2025-04-30");
    expect(when?.recurrence).toEqual(monthly(31));
  });

  test.each([
    ["first business day of each month", "2026-11-02"],
    ["the first tuesday of each month", "2026-11-03"],
    ["every 2nd and 4th wednesday", "2026-10-28"],
    ["first monday of every month starting oct 1", "2026-11-02"],
    ["every 0 days starting oct 20", "2026-10-27"],
  ])("%p keeps only its first date", (text, date) => {
    const when = resolveWhen(text, { now, repeating: true });
    expect(when?.date.toString()).toBe(date);
    expect(when?.recurrence).toBeNull();
  });
});

test.each([
  ["4pm", true],
  ["tomorrow 4pm", false],
])("%p is a clock-only phrase: %p", (text, clockOnly) => {
  expect(isClockOnly(readWhen(text).phrase)).toBe(clockOnly);
});
