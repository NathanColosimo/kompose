import { Temporal } from "temporal-polyfill";
import { lookup } from "./lexicon";

type DateRule = (year: number) => Temporal.PlainDate | null;

/** The `nth` (1-based; -1 = last) `weekday` (1 = Monday) of a month. */
export function nthWeekday(
  year: number,
  month: number,
  weekday: number,
  nth: number
) {
  if (nth > 0) {
    const first = Temporal.PlainDate.from({ day: 1, month, year });
    return first.add({
      days: ((weekday - first.dayOfWeek + 7) % 7) + (nth - 1) * 7,
    });
  }
  const last = Temporal.PlainDate.from({ day: 1, month, year })
    .add({ months: 1 })
    .subtract({ days: 1 });
  return last.subtract({ days: (last.dayOfWeek - weekday + 7) % 7 });
}

/** Western Easter (anonymous Gregorian algorithm). */
function easter(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Temporal.PlainDate.from({ day, month, year });
}

const fixed = (month: number, day: number) => (year: number) =>
  Temporal.PlainDate.from({ day, month, year });

const thanksgiving = (year: number) => nthWeekday(year, 11, 4, 4);
const laborDay = (year: number) => nthWeekday(year, 9, 1, 1);
const mlkDay = (year: number) => nthWeekday(year, 1, 1, 3);
const presidentsDay = (year: number) => nthWeekday(year, 2, 1, 3);

// Hong Kong Observatory Gregorian–lunar conversion tables, 1901–2100.
// Each entry is the Gregorian day of the year when the first lunar month begins.
// https://www.hko.gov.hk/en/gts/time/conversion.htm
const LUNAR_NEW_YEAR = [
  [50, 39, 29, 47, 35, 25, 44, 33, 22, 41], // 1901–1910
  [30, 49, 37, 26, 45, 34, 23, 42, 32, 51], // 1911–1920
  [39, 28, 47, 36, 24, 44, 33, 23, 41, 30], // 1921–1930
  [48, 37, 26, 45, 35, 24, 42, 31, 50, 39], // 1931–1940
  [27, 46, 36, 25, 44, 33, 22, 41, 29, 48], // 1941–1950
  [37, 27, 45, 34, 24, 43, 31, 49, 39, 28], // 1951–1960
  [46, 36, 25, 44, 33, 21, 40, 30, 48, 37], // 1961–1970
  [27, 46, 34, 23, 42, 31, 49, 38, 28, 47], // 1971–1980
  [36, 25, 44, 33, 51, 40, 29, 48, 37, 27], // 1981–1990
  [46, 35, 23, 41, 31, 50, 38, 28, 47, 36], // 1991–2000
  [24, 43, 32, 22, 40, 29, 49, 38, 26, 45], // 2001–2010
  [34, 23, 41, 31, 50, 39, 28, 47, 36, 25], // 2011–2020
  [43, 32, 22, 41, 29, 48, 37, 26, 44, 34], // 2021–2030
  [23, 42, 31, 50, 39, 28, 46, 35, 24, 43], // 2031–2040
  [32, 22, 41, 30, 48, 37, 26, 45, 33, 23], // 2041–2050
  [42, 32, 50, 39, 28, 46, 35, 24, 43, 33], // 2051–2060
  [21, 40, 29, 48, 36, 26, 45, 34, 23, 42], // 2061–2070
  [31, 50, 38, 27, 46, 36, 24, 43, 33, 22], // 2071–2080
  [40, 29, 48, 37, 26, 45, 34, 24, 41, 30], // 2081–2090
  [49, 38, 27, 46, 36, 25, 43, 32, 21, 40], // 2091–2100
];

function lunarNewYear(year: number) {
  const offset = year - 1901;
  const day = LUNAR_NEW_YEAR[Math.floor(offset / 10)]?.[offset % 10];
  return day ? fixed(1, 1)(year).add({ days: day - 1 }) : null;
}

// New Delhi Lakshmi Puja dates, 2023–2033.
// https://www.drikpanchang.com/festivals/lakshmipuja/festivals-lakshmipuja-timings.html
const DIWALI = [
  [11, 12],
  [11, 1],
  [10, 20],
  [11, 8],
  [10, 29],
  [10, 17],
  [11, 5],
  [10, 26],
  [11, 14],
  [11, 2],
  [10, 22],
] as const;

function diwali(year: number) {
  const date = DIWALI[year - 2023];
  return date ? fixed(date[0], date[1])(year) : null;
}

/**
 * US holidays and season starts people use as dates, by their words (each
 * word may also be read with an "s": "mothers day", "new years").
 */
export const HOLIDAYS: Record<string, DateRule> = {
  autumn: fixed(9, 22),
  "black friday": (year) => thanksgiving(year).add({ days: 1 }),
  "boxing day": fixed(12, 26),
  "canada day": fixed(7, 1),
  "chinese new year": lunarNewYear,
  christmas: fixed(12, 25),
  "cinco de may": fixed(5, 5),
  "cinco de mayo": fixed(5, 5),
  "columbus day": (year) => nthWeekday(year, 10, 1, 2),
  "cyber monday": (year) => thanksgiving(year).add({ days: 4 }),
  deepavali: diwali,
  deepawali: diwali,
  diwali,
  "earth day": fixed(4, 22),
  easter,
  "easter monday": (year) => easter(year).add({ days: 1 }),
  fall: fixed(9, 22),
  "father day": (year) => nthWeekday(year, 6, 7, 3),
  "good friday": (year) => easter(year).subtract({ days: 2 }),
  "groundhog day": fixed(2, 2),
  halloween: fixed(10, 31),
  "independence day": fixed(7, 4),
  juneteenth: fixed(6, 19),
  "labor day": laborDay,
  "labour day": laborDay,
  "lunar new year": lunarNewYear,
  "martin luther king day": mlkDay,
  "martin luther king jr": mlkDay,
  "memorial day": (year) => nthWeekday(year, 5, 1, -1),
  mlk: mlkDay,
  "mother day": (year) => nthWeekday(year, 5, 7, 2),
  "new year": fixed(1, 1),
  nye: fixed(12, 31),
  "patrick day": fixed(3, 17),
  "president day": presidentsDay,
  spring: fixed(3, 20),
  summer: fixed(6, 21),
  "tax day": fixed(4, 15),
  thanksgiving,
  valentine: fixed(2, 14),
  "veteran day": fixed(11, 11),
  winter: fixed(12, 21),
  xmas: fixed(12, 25),
};

/**
 * A holiday's date by name, or its eve's (the day before): in `year` if
 * given, else the next one on or after `today`.
 */
export function holidayDate(
  name: string,
  eve: boolean,
  year: number | null,
  today: Temporal.PlainDate,
  weekday?: { day: number; direction: -1 | 1 }
) {
  const rule = lookup(HOLIDAYS, name);
  if (!rule) {
    return null;
  }
  const on = (inYear: number) => {
    const holiday = rule(inYear);
    if (!holiday) {
      return null;
    }
    const date = eve ? holiday.subtract({ days: 1 }) : holiday;
    if (!weekday) {
      return date;
    }
    const { day, direction } = weekday;
    const distance = (direction * (day - date.dayOfWeek) + 7) % 7 || 7;
    return date.add({ days: direction * distance });
  };
  if (year !== null) {
    return on(year);
  }
  // A nearby weekday can cross New Year's, unlike the calendar holiday.
  const firstYear = weekday ? today.year - 1 : today.year;
  const lastYear = today.year + (weekday?.direction === -1 ? 2 : 1);
  for (let candidate = firstYear; candidate <= lastYear; candidate += 1) {
    const date = on(candidate);
    if (date && Temporal.PlainDate.compare(date, today) >= 0) {
      return date;
    }
  }
  return null;
}
