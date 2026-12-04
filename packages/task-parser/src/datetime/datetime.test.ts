import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { isClockOnly, resolveWhen } from "../when";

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

type Case = [text: string, date: string, time: string | null, end?: string];
const rows = (cases: Case[]) =>
  cases.map(
    ([text, date, time, end]): [
      string,
      string,
      string | null,
      string | null,
    ] => [text, date, time, end ?? null]
  );

describe("resolveWhen", () => {
  const cases: Case[] = [
    // Days and times
    ["tmrw 3", "2026-10-28", "15:00"],
    ["2moro @ noon", "2026-10-28", "12:00"],
    ["next tue morning", "2026-11-03", "09:00"],
    ["fri at 4:30", "2026-10-30", "16:30"],
    ["tuesday", "2026-10-27", null],
    ["next tuesday", "2026-11-03", null],
    ["monday week", "2026-11-09", null],
    ["next next tuesday", "2026-11-10", null],
    ["friday after next", "2026-11-06", null],
    ["tuesday next week", "2026-11-03", null],
    ["wedensday eve", "2026-10-28", "18:00"],
    ["thrus nite", "2026-10-29", "20:00"],
    ["tdy @ 5", "2026-10-27", "17:00"],
    ["tonight", "2026-10-27", "20:00"],
    ["first thing tomorrow", "2026-10-28", "09:00"],
    ["this afternoon", "2026-10-27", "13:00"],
    ["tomorrow after lunch", "2026-10-28", "13:00"],
    // Dates
    ["nov 3", "2026-11-03", null],
    ["November third", "2026-11-03", null],
    ["11/28/2026", "2026-11-28", null],
    ["11.03.26", "2026-03-11", null],
    ["2026-11-14", "2026-11-14", null],
    ["26-Oct-2026 14:00", "2026-10-26", "14:00"],
    ["the 15th", "2026-11-15", null],
    ["the twenty-second of november", "2026-11-22", null],
    ["Wed 28 Oct 9am", "2026-10-28", "09:00"],
    ["last day of February 2028", "2028-02-29", null],
    ["the last day of october", "2026-10-31", null],
    ["first monday of next month", "2026-11-02", null],
    // Clock times
    ["noonish", "2026-10-27", "12:00"],
    ["4.30pm", "2026-10-27", "16:30"],
    ["8.30", "2026-10-28", "08:30"],
    ["15:30h", "2026-10-27", "15:30"],
    ["ten to eight", "2026-10-28", "07:50"],
    ["ten to eight pm", "2026-10-27", "19:50"],
    ["quarter to 12pm", "2026-10-27", "11:45"],
    ["quarter to 12am", "2026-10-27", "23:45"],
    ["quarter to eight in the evening", "2026-10-27", "19:45"],
    ["quarter to 5", "2026-10-27", "16:45"],
    ["half past 3", "2026-10-27", "15:30"],
    ["ten to midnight", "2026-10-27", "23:50"],
    ["quarter to midnight tonight", "2026-10-27", "23:45"],
    ["ten to midnight friday", "2026-10-30", "23:50"],
    ["nine forty five", "2026-10-28", "09:45"],
    ["at 1530", "2026-10-27", "15:30"],
    ["Mon 07:00", "2026-11-02", "07:00"],
    ["at 4", "2026-10-27", "16:00"],
    ["at 10", "2026-10-28", "10:00"],
    ["midnight", "2026-10-28", "00:00"],
    // Ranges
    ["2-3pm", "2026-10-27", "14:00", "15:00"],
    ["11-1pm", "2026-10-28", "11:00", "13:00"],
    ["7-8am friday", "2026-10-30", "07:00", "08:00"],
    ["from 9 till noon", "2026-10-28", "09:00", "12:00"],
    ["from six to 8pm", "2026-10-27", "18:00", "20:00"],
    ["six to 8pm", "2026-10-27", "18:00", "20:00"],
    ["from nine to noon", "2026-10-28", "09:00", "12:00"],
    ["from eleven to midnight", "2026-10-27", "23:00", "00:00"],
    ["from eleven to one pm", "2026-10-28", "11:00", "13:00"],
    // A common minute amount in words before a bare hour stays a relative
    // clock; digits before a later hour are a range.
    ["five to six", "2026-10-27", "17:55"],
    ["5 to 6", "2026-10-27", "17:00", "18:00"],
    ["10 to 4", "2026-10-27", "15:50"],
    ["five to six pm", "2026-10-27", "17:00", "18:00"],
    ["from five to six", "2026-10-27", "17:00", "18:00"],
    ["between 12 and 1:30", "2026-10-27", "12:00", "13:30"],
    // Offsets and periods
    ["in a fortnight", "2026-11-10", null],
    ["a week from friday", "2026-11-06", null],
    ["in a quarter of an hour", "2026-10-27", "11:45"],
    ["in three quarters of an hour", "2026-10-27", "12:15"],
    ["in three-quarters of an hour", "2026-10-27", "12:15"],
    ["in half-an-hour", "2026-10-27", "12:00"],
    ["in a half hour", "2026-10-27", "12:00"],
    ["in 1½ hours", "2026-10-27", "13:00"],
    ["in two and a quarter hours", "2026-10-27", "13:45"],
    ["in two and three quarters of an hour", "2026-10-27", "14:15"],
    ["in two and a half hours", "2026-10-27", "14:00"],
    ["in 2 hours", "2026-10-27", "13:30"],
    ["in an hour and a half", "2026-10-27", "13:00"],
    ["the week after next", "2026-11-10", null],
    ["Friday week after next", "2026-11-13", null],
    ["Friday of the week after next", "2026-11-13", null],
    ["eod", "2026-10-27", null],
    ["close of business friday", "2026-10-30", null],
    ["EOD tomorrow", "2026-10-28", null],
    ["end of the workweek", "2026-10-30", null],
    ["end of next quarter", "2027-03-31", null],
    ["last day of this quarter", "2026-12-31", null],
    ["close of business", "2026-10-27", null],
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
    // Typos, plurals and possessives, "st"/"jr", a year, a Thursday's weekend
    ["thanksgivng", "2026-11-26", null],
    ["halloweeen", "2026-10-31", null],
    ["memorial dya", "2027-05-31", null],
    ["mothers day", "2027-05-09", null],
    ["presidents' day", "2027-02-15", null],
    ["st paddys day", "2027-03-17", null],
    ["martin luther king jr day", "2027-01-18", null],
    ["christmas eve 2027", "2027-12-24", null],
    ["thanksgiving weekend", "2026-11-28", null],
    // Zone words aren't corrected to holidays.
    ["3pm eastern", "2026-10-27", "15:00"],
    // Time zones: abbreviations name the region, with its daylight saving.
    ["3pm Los Angeles time", "2026-10-27", "18:00"],
    ["nov 3 at 9am in taipei time", "2026-11-02", "20:00"],
    ["nov 3 at 8am in hong kong time", "2026-11-02", "19:00"],
    ["nov 3 at noon perth time", "2026-11-02", "23:00"],
    ["3pm PT", "2026-10-27", "18:00"],
    ["9am PST", "2026-10-27", "12:00"],
    ["noon ET tomorrow", "2026-10-28", "12:00"],
    // Other languages
    ["mañana a las 5", "2026-10-28", "17:00"],
    ["mañana a las 8 y media", "2026-10-28", "08:30"],
    ["demain 14h", "2026-10-28", "14:00"],
    ["am Freitag um 11", "2026-10-30", "11:00"],
    ["am Samstag um halb zehn", "2026-10-31", "09:30"],
    ["bis zum 3. November", "2026-11-03", null],
    ["明日 15時", "2026-10-28", "15:00"],
    ["来週の火曜日", "2026-11-03", null],
    ["再来週", "2026-11-10", null],
    ["domani alle 4", "2026-10-28", "16:00"],
    ["alle otto", "2026-10-28", "08:00"],
    ["a las ocho y media", "2026-10-28", "08:30"],
    ["ocho y cuarto", "2026-10-28", "08:15"],
    ["a las nueve menos cuarto", "2026-10-28", "08:45"],
    ["午後3時半", "2026-10-27", "15:30"],
    ["午後3時30分", "2026-10-27", "15:30"],
    ["3時5分", "2026-10-27", "15:05"],
    ["午後15時", "2026-10-27", "15:00"],
    // Words on Object.prototype are just words.
    ["tomorrow constructor", "2026-10-28", null],
    ["__proto__ friday", "2026-10-30", null],
    // The next leap day.
    ["leap day 2028", "2028-02-29", null],
    ["feb 29", "2028-02-29", null],
  ];
  test.each(rows(cases))("%p", (text, date, time, end) => {
    expect(read(text)).toEqual([date, time, end]);
  });

  // Friday 23 Oct, 10:00.
  const fridayCases: Case[] = [
    ["tomorrow", "2026-10-24", null],
    ["tmr", "2026-10-24", null],
    ["tomorrow at 4am", "2026-10-24", "04:00"],
    ["next tue 3pm", "2026-10-27", "15:00"],
    ["noon tmrw", "2026-10-24", "12:00"],
    ["in two business days", "2026-10-27", null],
    ["in five business days", "2026-10-30", null],
    ["two business days after friday", "2026-10-27", null],
    ["in 45 minutes", "2026-10-23", "10:45"],
    ["in 2h", "2026-10-23", "12:00"],
    ["nov 1", "2026-11-01", null],
    ["on the 1st", "2026-11-01", null],
    ["weds", "2026-10-28", null],
    ["thu 10/29", "2026-10-29", null],
    ["nov 3 2026", "2026-11-03", null],
    ["Nov 2, 10:00", "2026-11-02", "10:00"],
    ["saturday morning, nov 1", "2026-11-01", "09:00"],
    ["sat morn", "2026-10-24", "09:00"],
    ["sat morning", "2026-10-24", "09:00"],
    ["thurs a.m.", "2026-10-29", "09:00"],
    ["friday nights at 9", "2026-10-23", "21:00"],
    ["tomorrow at lunch", "2026-10-24", "12:00"],
    ["tuesday's 11am appointment", "2026-10-27", "11:00"],
    ["every weekday at 9:30", "2026-10-26", "09:30"],
    // Clock times
    ["18h", "2026-10-23", "18:00"],
    ["9h30 tomorrow", "2026-10-24", "09:30"],
    ["tomorrow half nine", "2026-10-24", "09:30"],
    ["11/3 0630", "2026-11-03", "06:30"],
    ["tomorrow 1545", "2026-10-24", "15:45"],
    ["at 2130", "2026-10-23", "21:30"],
    ["tonight about eight", "2026-10-23", "20:00"],
    ["tmrw 4ish", "2026-10-24", "16:00"],
    ["wednesday around four", "2026-10-28", "16:00"],
    ["thursday at nine forty five", "2026-10-29", "09:45"],
    ["10/23 after 6", "2026-10-23", "18:00"],
    // A bare hour 1-7 is in the afternoon; 8-11 in the morning.
    ["4:30", "2026-10-23", "16:30"],
    ["5 tmrw", "2026-10-24", "17:00"],
    ["tomorrow at 4", "2026-10-24", "16:00"],
    ["in 2 days at 4", "2026-10-25", "16:00"],
    ["tomorrow at 9:30", "2026-10-24", "09:30"],
    // Ranges
    ["3pm-5pm thursday", "2026-10-29", "15:00", "17:00"],
    ["tuesday 2-3:30pm", "2026-10-27", "14:00", "15:30"],
    ["tue 2-4", "2026-10-27", "14:00", "16:00"],
    ["thu 9-10am", "2026-10-29", "09:00", "10:00"],
    ["11-1pm fri", "2026-10-23", "11:00", "13:00"],
    ["12–2 tomorrow", "2026-10-24", "12:00", "14:00"],
    ["from 3 to 5", "2026-10-23", "15:00", "17:00"],
    // Zones
    ["3pm ET", "2026-10-23", "15:00"],
    ["14:00 UTC", "2026-10-23", "10:00"],
    // Other languages
    ["mañana a las 6", "2026-10-24", "18:00"],
    ["mañana a las cuatro", "2026-10-24", "16:00"],
    ["demain matin", "2026-10-24", "09:00"],
    ["明日の朝", "2026-10-24", "09:00"],
    ["viernes", "2026-10-23", null],
    // Shorthand and typos
    ["tomorow", "2026-10-24", null],
    ["thrusday morning", "2026-10-29", "09:00"],
    ["wednsday", "2026-10-28", null],
    ["3p", "2026-10-23", "15:00"],
    ["thu 9a", "2026-10-29", "09:00"],
    ["next_tue", "2026-10-27", null],
    ["oct+28", "2026-10-28", null],
    ["tmrw tmrw", "2026-10-24", null],
    // Offsets and periods
    ["a week from tuesday", "2026-11-03", null],
    ["2 days after friday", "2026-10-25", null],
    ["day after tomorrow", "2026-10-25", null],
    ["week after next", "2026-11-06", null],
    ["end of quarter", "2026-12-31", null],
    ["eoq", "2026-12-31", null],
    ["eoy", "2026-12-31", null],
    ["cob", "2026-10-23", null],
    ["mid november", "2026-11-15", null],
    ["november", "2026-11-01", null],
    ["this summer", "2027-06-21", null],
    ["this week", "2026-10-23", null],
    ["later today", "2026-10-23", null],
    ["tomorrow through friday", "2026-10-24", null],
    ["the fifteenth", "2026-11-15", null],
    ["by the twenty-first", "2026-11-21", null],
    ["the fifth of next month", "2026-11-05", null],
    // Holidays
    ["thanksgiving", "2026-11-26", null],
    ["new year's", "2027-01-01", null],
    ["new years eve", "2026-12-31", null],
    ["labor day", "2027-09-06", null],
    ["memorial day", "2027-05-31", null],
    ["easter", "2027-03-28", null],
    ["halloween", "2026-10-31", null],
    // Circumstances around the date are dropped.
    ["saturday's bridal trial", "2026-10-24", null],
    ["tues after breakfast", "2026-10-27", null],
    ["friday's visit", "2026-10-23", null],
    ["nov 2 after london open", "2026-11-02", null],
    ["monday once the kiln's cool", "2026-10-26", null],
  ];
  test.each(rows(fridayCases))("%p on a Friday", (text, date, time, end) => {
    expect(read(text, friday)).toEqual([date, time, end]);
  });

  test.each([
    // "In 1 hour" is elapsed time across a daylight saving change.
    [
      "2026-03-08T01:30:00-05:00[America/New_York]",
      "in 1 hour",
      "2026-03-08",
      "03:30",
    ],
    [
      "2026-11-01T01:30:00-04:00[America/New_York]",
      "in 1 hour",
      "2026-11-01",
      "01:30",
    ],
    [
      "2026-11-30T10:00:00-05:00[America/New_York]",
      "the 31st",
      "2026-12-31",
      null,
    ],
    // After February in a leap year, the next leap day is 4 years on.
    ["2028-03-05T10:00:00+01:00[Europe/Berlin]", "feb 29", "2032-02-29", null],
    [
      "2026-11-30T10:00:00-05:00[America/New_York]",
      "November 30 at eight in Los Angeles",
      "2026-11-30",
      "11:00",
    ],
    [
      "2026-11-30T10:00:00-05:00[America/New_York]",
      "Jan 1 at ten before 00:05",
      "2026-12-31",
      "23:55",
    ],
    [
      "2026-11-30T10:00:00-05:00[America/New_York]",
      "Dec 31 at ten past 23:55",
      "2027-01-01",
      "00:05",
    ],
  ])("at %p, %p", (at, text, date, time) => {
    expect(read(text, zoned(at))).toEqual([date, time, null]);
  });

  test.each([
    "later this week",
    "after lunch",
    "before lunch",
    "the first frost",
    "recital week",
    "bridal",
    "groceries",
    "  ",
    "constructor",
    "at once",
    "feb 30",
    "feb 29 2027",
    "leap day 2027",
    "the 31st of next month",
  ])("%p names no date", (text) => {
    expect(read(text)).toBeNull();
  });
});

describe("repeats", () => {
  test.each([
    [
      "every weekday at 9",
      "2026-10-28",
      { byDay: ["MO", "TU", "WE", "TH", "FR"], freq: "WEEKLY", interval: 1 },
    ],
    [
      "every other mon",
      "2026-11-02",
      { byDay: ["MO"], freq: "WEEKLY", interval: 2 },
    ],
    [
      "1st of every month",
      "2026-11-01",
      { byMonthDay: 1, freq: "MONTHLY", interval: 1 },
    ],
    ["every single day", "2026-10-27", { freq: "DAILY", interval: 1 }],
    [
      "every third day starting today",
      "2026-10-27",
      { freq: "DAILY", interval: 3 },
    ],
    [
      "once each quarter",
      "2026-10-27",
      { byMonthDay: 27, freq: "MONTHLY", interval: 3 },
    ],
    ["every april 5th", "2027-04-05", { freq: "YEARLY", interval: 1 }],
    ["every year on leap day", "2028-02-29", { freq: "YEARLY", interval: 1 }],
    [
      "every weekend on saturday mornings at 9am",
      "2026-10-31",
      { byDay: ["SA"], freq: "WEEKLY", interval: 1 },
    ],
    ["every 3 days", "2026-10-27", { freq: "DAILY", interval: 3 }],
    [
      "mon wed fri 7am",
      "2026-10-28",
      { byDay: ["MO", "WE", "FR"], freq: "WEEKLY", interval: 1 },
    ],
    [
      "monthly on the 15th",
      "2026-11-15",
      { byMonthDay: 15, freq: "MONTHLY", interval: 1 },
    ],
    ["every year on mar 3", "2027-03-03", { freq: "YEARLY", interval: 1 }],
    ["each 30 April", "2027-04-30", { freq: "YEARLY", interval: 1 }],
    [
      "every 2 quarters",
      "2026-10-27",
      { byMonthDay: 27, freq: "MONTHLY", interval: 6 },
    ],
    [
      "every third quarter",
      "2026-10-27",
      { byMonthDay: 27, freq: "MONTHLY", interval: 9 },
    ],
    ["every half hour", "2026-10-27", null],
    ["every quarter-hour", "2026-10-27", null],
    [
      "every tue until dec",
      "2026-10-27",
      { byDay: ["TU"], freq: "WEEKLY", interval: 1, until: "2026-12-01" },
    ],
    [
      "every day for 2 weeks",
      "2026-10-27",
      { count: 14, freq: "DAILY", interval: 1 },
    ],
    [
      "every Sunday at 4 for the next 4 weeks",
      "2026-11-01",
      { byDay: ["SU"], count: 4, freq: "WEEKLY", interval: 1 },
    ],
    [
      "every sunday starting next week",
      "2026-11-08",
      { byDay: ["SU"], freq: "WEEKLY", interval: 1 },
    ],
    [
      "every evening this week",
      "2026-10-27",
      { freq: "DAILY", interval: 1, until: "2026-11-01" },
    ],
    ["q2 weeks", "2026-10-27", { byDay: ["TU"], freq: "WEEKLY", interval: 2 }],
    [
      "chaque lundi",
      "2026-11-02",
      { byDay: ["MO"], freq: "WEEKLY", interval: 1 },
    ],
    [
      "montag bis freitag",
      "2026-10-27",
      { byDay: ["MO", "TU", "WE", "TH", "FR"], freq: "WEEKLY", interval: 1 },
    ],
    ["毎晩 21時", "2026-10-27", { freq: "DAILY", interval: 1 }],
    // "for" counts occurrences, not days.
    [
      "every week for 3 weeks",
      "2026-10-27",
      { byDay: ["TU"], count: 3, freq: "WEEKLY", interval: 1 },
    ],
    [
      "monthly for 3 months",
      "2026-10-27",
      { byMonthDay: 27, count: 3, freq: "MONTHLY", interval: 1 },
    ],
    [
      "yearly for 3 years",
      "2026-10-27",
      { count: 3, freq: "YEARLY", interval: 1 },
    ],
  ])("%p", (text, date, recurrence) => {
    const when = resolveWhen(text, { now, repeating: true });
    expect(when?.date.toString()).toBe(date);
    expect(when?.recurrence).toEqual(recurrence as never);
  });

  test("a leap-day repeat can start more than two years away", () => {
    const when = resolveWhen("every year on feb 29", {
      now: zoned("2025-01-01T10:00:00-05:00[America/New_York]"),
      repeating: true,
    });
    expect(when?.date.toString()).toBe("2028-02-29");
    expect(when?.recurrence).toEqual({ freq: "YEARLY", interval: 1 });
  });

  test.each([
    ["first business day of each month", "2026-11-02"],
    ["the first tuesday of each month", "2026-11-03"],
    ["every 2nd and 4th wednesday", "2026-10-28"],
    ["last day of each month at 11pm", "2026-10-31"],
  ])("%p keeps only its first date", (text, date) => {
    const when = resolveWhen(text, { now, repeating: true });
    expect(when?.date.toString()).toBe(date);
    expect(when?.recurrence).toBeNull();
  });
});

test.each([
  ["4pm", true],
  ["17h", true],
  ["half nine", true],
  ["tomorrow 4pm", false],
  ["the 28th", false],
])("isClockOnly(%p) is %p", (text, clockOnly) => {
  expect(isClockOnly(text)).toBe(clockOnly);
});

describe("localized dates and clocks", () => {
  test.each([
    ["в пятницу", "2026-10-30", null],
    ["к понедельнику", "2026-11-02", null],
    ["чт утром", "2026-10-29", "09:00"],
    ["завтра вечером", "2026-10-28", "18:00"],
    ["завтра в десять", "2026-10-28", "10:00"],
    ["сегодня часам к шести", "2026-10-27", "18:00"],
    ["02.12. после обеда", "2026-12-02", "13:00"],
    ["कल ६ बजे", "2026-10-28", "18:00"],
    ["शनिवार शाम 5 के आसपास", "2026-10-31", "17:00"],
    ["somvar", "2026-11-02", null],
    ["aaj", "2026-10-27", null],
    ["parso", "2026-10-29", null],
    ["يوم الخميس", "2026-10-29", null],
    ["بكرة ٩ص", "2026-10-28", "09:00"],
    ["ayer", "2026-10-26", null],
    ["las cinco", "2026-10-27", "17:00"],
    ["hj", "2026-10-27", null],
    ["amanhã às dez", "2026-10-28", "10:00"],
    ["amanhã às 7h30", "2026-10-28", "19:30"],
    ["amnh às 15h", "2026-10-28", "15:00"],
    ["jeudi à 18 h 30", "2026-10-29", "18:30"],
    ["jeudi mat", "2026-10-29", "09:00"],
    ["Mar 7h45", "2026-10-27", "07:45"],
    ["Mo. um 5 Uhr", "2026-11-02", "17:00"],
    ["um 5 Uhr", "2026-10-27", "17:00"],
    ["um 9.03 Uhr", "2026-10-28", "09:03"],
    ["в 9.03", "2026-10-28", "09:03"],
    ["02.12 в 10:00", "2026-12-02", "10:00"],
    ["tra 2 giorni", "2026-10-29", null],
    ["dans 2 heures", "2026-10-27", "13:30"],
    ["через 2 дня", "2026-10-29", null],
  ] as const)("%s", (phrase, date, time) => {
    expect(read(phrase)).toEqual([date, time, null]);
  });

  test("Devanagari digits follow the task clock convention", () => {
    const at = zoned("2026-10-23T10:00:00-04:00[America/New_York]");
    expect(read("कल ६ बजे", at)).toEqual(["2026-10-24", "18:00", null]);
  });
});

describe("disputed calendar and clock formats", () => {
  test.each([
    [
      "2027-07-04T01:30:00-04:00[America/New_York]",
      "accion de gracias",
      "2027-11-25",
      null,
    ],
    [
      "2026-12-31T16:45:00-08:00[America/Los_Angeles]",
      "nine am central",
      "2027-01-01",
      "07:00",
    ],
    [
      "2027-02-28T21:00:00-06:00[America/Chicago]",
      "Tuesday at 9 Eastern",
      "2027-03-02",
      "08:00",
    ],
    [
      "2026-10-23T10:00:00-04:00[America/New_York]",
      "15:00Z",
      "2026-10-23",
      "11:00",
    ],
    [
      "2027-04-30T18:10:00+09:00[Asia/Tokyo]",
      "7am mountain time the Tuesday after Memorial Day",
      "2027-06-01",
      "22:00",
    ],
    [
      "2027-02-28T21:00:00-06:00[America/Chicago]",
      "4:30pm india time the thursday before diwali",
      "2027-10-28",
      "06:00",
    ],
    [
      "2027-06-15T12:00:00+10:00[Australia/Sydney]",
      "4pm on Lunar New Year’s Eve",
      "2028-01-25",
      "16:00",
    ],
    [
      "2026-10-23T10:00:00-04:00[America/New_York]",
      "китайского Нового года",
      "2027-02-06",
      null,
    ],
    [
      "2027-11-25T06:00:00-05:00[America/New_York]",
      "दिवाली",
      "2028-10-17",
      null,
    ],
    [
      "2027-07-04T01:30:00-04:00[America/New_York]",
      "大晦日",
      "2027-12-31",
      null,
    ],
    [
      "2026-10-31T23:30:00-04:00[America/New_York]",
      "03-12",
      "2027-03-12",
      null,
    ],
    [
      "2026-12-31T16:45:00-08:00[America/Los_Angeles]",
      "730",
      "2026-12-31",
      "19:30",
    ],
    [
      "2026-12-31T16:45:00-08:00[America/Los_Angeles]",
      "0730",
      "2027-01-01",
      "07:30",
    ],
    [
      "2027-06-15T12:00:00+10:00[Australia/Sydney]",
      "11 on Thursday",
      "2027-06-17",
      "11:00",
    ],
    [
      "2026-10-23T10:00:00-04:00[America/New_York]",
      "december oh five",
      "2026-12-05",
      null,
    ],
  ] as const)("%s %s", (reference, phrase, date, time) => {
    expect(read(phrase, zoned(reference))).toEqual([date, time, null]);
  });
});

describe("elapsed clock offsets", () => {
  test("a quarter of a fortnight is 84 hours from now", () => {
    expect(read("in a quarter of a fortnight")).toEqual([
      "2026-10-30",
      "23:30",
      null,
    ]);
  });

  test("fractional elapsed and calendar units never throw", () => {
    const fractions = ["half a", "a quarter of a", "¾", "1.5", "2⅓"];
    const units = [
      "minute",
      "hour",
      "day",
      "week",
      "fortnight",
      "month",
      "year",
      "business day",
    ];
    for (const fraction of fractions) {
      for (const unit of units) {
        const phrase = `in ${fraction} ${unit}`;
        expect(() => read(phrase), phrase).not.toThrow();
      }
    }
  });

  test.each([
    ["in 1½ to 2 hours", "2026-10-27", null],
    ["in 1.5 to 2h", "2026-10-27", null],
    ["in 1.5 to 2 hours", "2026-10-27", null],
    ["in 1 to 1.5 hours", "2026-10-27", null],
    ["in 3.5 hrs", "2026-10-27", "15:00"],
    ["after 2h", "2026-10-27", "13:30"],
    ["2h from now", "2026-10-27", "13:30"],
  ] as const)("%s", (phrase, date, time) => {
    expect(read(phrase)).toEqual([date, time, null]);
  });
});

describe("dotted numbers prefer clocks with clock context and dates with date context", () => {
  test.each(
    rows([
      ["from 9.05 to 9.10", "2026-10-28", "09:05", "09:10"],
      ["tomorrow morning 7.05", "2026-10-28", "07:05"],
      ["tomorrow 7.05", "2026-10-28", "19:05"],
      ["Friday 9.05 at 10:00", "2026-10-30", "09:05"],
      ["9.05 ET", "2026-10-28", "09:05"],
      ["at 7.30", "2026-10-27", "19:30"],
      ["around 7.03", "2026-10-27", "19:03"],
      ["before 9.05", "2026-10-28", "09:05"],
      ["06.05", "2026-10-28", "06:05"],
      ["9.30pm", "2026-10-27", "21:30"],
      ["27.11", "2026-11-27", null],
      ["3.11.", "2026-11-03", null],
      ["12.03.", "2027-03-12", null],
      ["12.03.2027", "2027-03-12", null],
      ["am 12.03", "2027-03-12", null],
      ["il 21.12 alle 19", "2026-12-21", "19:00"],
      ["den 21.12", "2026-12-21", null],
      ["el 21.12", "2026-12-21", null],
      ["le 21.12", "2026-12-21", null],
      ["o 21.12", "2026-12-21", null],
      ["a 21.12", "2026-12-21", null],
      ["21.12 alle 19", "2026-12-21", "19:00"],
      ["21.12 à 19", "2026-12-21", "19:00"],
      ["21.12 um 19", "2026-12-21", "19:00"],
      ["21.12 a las 19", "2026-12-21", "19:00"],
      ["21.12 às 19", "2026-12-21", "19:00"],
      ["21.12 в 19", "2026-12-21", "19:00"],
      ["02.12 09:00", "2026-12-02", "09:00"],
      ["02.12 at 7pm", "2026-12-02", "19:00"],
      ["09:00 at 02.12", "2026-12-02", "09:00"],
    ])
  )("%s", (phrase, date, time, end) => {
    expect(read(phrase)).toEqual([date, time, end]);
  });

  test("a version number cannot supply a clock for a named day", () => {
    expect(read("tomorrow v1.2")).toEqual(["2026-10-28", null, null]);
  });

  test.each(["v1.2", "3.5 hrs", "2.5 hours", "9.60", "at 9.60", "32.03"])(
    "%s supplies no date or clock",
    (phrase) => {
      expect(read(phrase)).toBeNull();
    }
  );
});

test("an upcoming weekday before New Year can belong to the second holiday year", () => {
  const december = zoned("2026-12-31T10:00:00-05:00[America/New_York]");
  expect(read("the Monday before New Year's Day", december)).toEqual([
    "2027-12-27",
    null,
    null,
  ]);
});

test.each([
  ["daqui a 15 minutos", "2026-10-27", "11:45"],
  ["daqui a uma hora", "2026-10-27", "12:30"],
  ["in zwei Stunden", "2026-10-27", "13:30"],
  ["en dos horas", "2026-10-27", "13:30"],
  ["dans deux heures", "2026-10-27", "13:30"],
  ["fra due ore", "2026-10-27", "13:30"],
  ["tra venti minuti", "2026-10-27", "11:50"],
  ["dans une demi-heure", "2026-10-27", "12:00"],
  ["بعد غد", "2026-10-29", null],
  ["غدا صباحا", "2026-10-28", "09:00"],
  ["بعد ظهر الجمعة", "2026-10-30", "13:00"],
  ["هذا المساء", "2026-10-27", "18:00"],
  ["بعد ٢٠ دقيقة", "2026-10-27", "11:50"],
  ["بعد ساعتين", "2026-10-27", "13:30"],
  ["२० मिनट बाद", "2026-10-27", "11:50"],
  ["3pm Pacific", "2026-10-27", "18:00"],
  ["3pm Mountain", "2026-10-27", "17:00"],
  ["3pm Central", "2026-10-27", "16:00"],
  ["3pm Eastern", "2026-10-27", "15:00"],
  ["en 2 semanas", "2026-11-10", null],
  ["dans 2 mois", "2026-12-27", null],
  ["tra 2 settimane", "2026-11-10", null],
  ["10 января в 14:00", "2027-01-10", "14:00"],
  ["7 марта в 10:00", "2027-03-07", "10:00"],
  ["الجمعة ٦ ص", "2026-10-30", "06:00"],
  ["आज दो बजे", "2026-10-27", "14:00"],
  ["kal do baje", "2026-10-28", "14:00"],
  ["aaj baarah baje", "2026-10-27", "12:00"],
] as const)("localized schedule %s", (phrase, date, time) => {
  expect(read(phrase)).toEqual([date, time, null]);
});
