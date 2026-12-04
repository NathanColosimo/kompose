/**
 * Words of date phrases: canonical English forms, the shorthand and
 * misspellings people type, and shared duration vocabulary.
 */

/**
 * `table[key]` for a key from user text: an own entry only, so words like
 * "constructor" don't reach Object.prototype.
 */
export function lookup<T>(
  table: Readonly<Record<string, T>>,
  key: string | null | undefined
): T | undefined {
  return key != null && Object.hasOwn(table, key) ? table[key] : undefined;
}

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

/** Day parts and the hour a task in them starts. */
export const DAY_PARTS = { afternoon: 13, evening: 18, morning: 9, night: 20 };
export type DayPart = keyof typeof DAY_PARTS;

export const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  couple: 2,
  eight: 8,
  eighteen: 18,
  eleven: 11,
  few: 3,
  fifteen: 15,
  eighty: 80,
  fifty: 50,
  five: 5,
  forty: 40,
  four: 4,
  fourteen: 14,
  nine: 9,
  nineteen: 19,
  ninety: 90,
  one: 1,
  seven: 7,
  seventeen: 17,
  seventy: 70,
  six: 6,
  sixteen: 16,
  sixty: 60,
  ten: 10,
  thirteen: 13,
  thirty: 30,
  three: 3,
  twelve: 12,
  twenty: 20,
  two: 2,
  zero: 0,
};

const ORDINAL_LIST = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
  "eleventh",
  "twelfth",
  "thirteenth",
  "fourteenth",
  "fifteenth",
  "sixteenth",
  "seventeenth",
  "eighteenth",
  "nineteenth",
  "twentieth",
];
export const ORDINAL_WORDS: Record<string, number> = {
  ...Object.fromEntries(ORDINAL_LIST.map((word, index) => [word, index + 1])),
  last: -1,
  thirtieth: 30,
};

/** Calendar and elapsed units shared by date and duration readers. */
export const TIME_UNITS = {
  minute: {
    aliases: ["m", "min", "mins", "mn"],
    minutes: 1,
  },
  hour: {
    aliases: ["h", "hr", "hrs"],
    minutes: 60,
  },
  day: {
    aliases: ["d"],
    minutes: 1440,
  },
  week: {
    aliases: ["w", "wk", "wks"],
    minutes: 10_080,
  },
  month: {
    aliases: ["mo", "mos", "mth", "mths"],
    minutes: null,
  },
  year: {
    aliases: ["yr", "yrs"],
    minutes: null,
  },
} as const;

export type Unit = keyof typeof TIME_UNITS;

const UNIT_ENTRIES = Object.entries(TIME_UNITS) as [
  Unit,
  (typeof TIME_UNITS)[Unit],
][];

export const UNIT_WORDS: Readonly<Record<string, Unit>> = Object.fromEntries(
  UNIT_ENTRIES.flatMap(([unit, { aliases }]) =>
    [unit, `${unit}s`, ...aliases].map((word) => [word, unit])
  )
);
export const UNIT_WORD_PATTERN = Object.keys(UNIT_WORDS).join("|");

/** Shorthand and common misspellings, to their canonical word(s). */
export const ALIASES: Record<string, string> = {
  ...Object.fromEntries(
    UNIT_ENTRIES.flatMap(([unit, { aliases }]) =>
      aliases
        .filter((alias) => alias.length > 1 || alias === "h")
        .map((alias) => [alias, alias.endsWith("s") ? `${unit}s` : unit])
    )
  ),
  "2day": "today",
  "2mrw": "tomorrow",
  "2mro": "tomorrow",
  "2mrow": "tomorrow",
  "2moro": "tomorrow",
  "2morow": "tomorrow",
  "2morro": "tomorrow",
  "2morrow": "tomorrow",
  "2nite": "tonight",
  "2night": "tonight",
  "2nyt": "tonight",
  aft: "afternoon",
  annually: "yearly",
  arvo: "afternoon",
  aftn: "afternoon",
  b4: "before",
  bday: "birthday",
  cob: "eod",
  ea: "each",
  ev: "every",
  evry: "every",
  evng: "evening",
  eves: "evenings",
  mon: "monday",
  mons: "mondays",
  mornin: "morning",
  morn: "morning",
  morns: "mornings",
  mrng: "morning",
  nite: "night",
  nites: "nights",
  nxt: "next",
  tdy: "today",
  til: "until",
  till: "until",
  tmr: "tomorrow",
  tmrrw: "tomorrow",
  tmrw: "tomorrow",
  tmw: "tomorrow",
  tmro: "tomorrow",
  tmrow: "tomorrow",
  tmoro: "tomorrow",
  tomo: "tomorrow",
  tomorow: "tomorrow",
  tomoz: "tomorrow",
  tom: "tomorrow",
  tonite: "tonight",
  tnite: "tonight",
  thru: "through",
  tues: "tuesday",
  tue: "tuesday",
  wed: "wednesday",
  weds: "wednesday",
  wkly: "weekly",
  wknd: "weekend",
  wkend: "weekend",
  wkends: "weekends",
  wknds: "weekends",
  thu: "thursday",
  thur: "thursday",
  thurs: "thursday",
  thr: "thursday",
  fri: "friday",
  frii: "friday",
  fortnightly: "fortnightly",
  sat: "saturday",
  sun: "sunday",
  jan: "january",
  feb: "february",
  mar: "march",
  apr: "april",
  jun: "june",
  jul: "july",
  aug: "august",
  sep: "september",
  sept: "september",
  oct: "october",
  nov: "november",
  dec: "december",
  noonish: "noon",
  midday: "noon",
  lunchtime: "lunch",
  dinnertime: "dinner",
  supper: "dinner",
  untill: "until",
  everyday: "every day",
  dya: "day",
  vday: "valentine",
  mothersday: "mother day",
  fathersday: "father day",
  newyears: "new year",
  newyear: "new year",
  paddy: "patrick",
  paddys: "patrick",
  "o'clock": "oclock",
  othr: "other",
};

/** Words typos are corrected toward (edit distance, same first letter). */
export const CORRECTABLE = [
  ...WEEKDAYS,
  ...MONTHS.filter((month) => month.length > 4),
  "tomorrow",
  "today",
  "tonight",
  "morning",
  "afternoon",
  "evening",
  "weekend",
  "weekday",
  "weekdays",
  "midnight",
  "every",
  "until",
  "through",
  // Distinctive holiday words ("mother", "father" aren't: "further").
  "christmas",
  "xmas",
  "thanksgiving",
  "halloween",
  "valentine",
  "easter",
  "juneteenth",
  "independence",
  "memorial",
  "veteran",
  "president",
  "groundhog",
  "columbus",
  "patrick",
  "fortnight",
  "starting",
  "beginning",
];

export const ZONES: Record<string, string> = {
  // People write "PST" in summer meaning Pacific time: abbreviations name
  // the region, with its daylight saving.
  aedt: "Australia/Sydney",
  aest: "Australia/Sydney",
  akdt: "America/Anchorage",
  akst: "America/Anchorage",
  bst: "Europe/London",
  cdt: "America/Chicago",
  cest: "Europe/Paris",
  cet: "Europe/Paris",
  cst: "America/Chicago",
  central: "America/Chicago",
  ct: "America/Chicago",
  eastern: "America/New_York",
  edt: "America/New_York",
  est: "America/New_York",
  et: "America/New_York",
  gmt: "UTC",
  hst: "Pacific/Honolulu",
  ist: "Asia/Kolkata",
  jst: "Asia/Tokyo",
  mdt: "America/Denver",
  mountain: "America/Denver",
  mst: "America/Denver",
  mt: "America/Denver",
  msk: "Europe/Moscow",
  pacific: "America/Los_Angeles",
  pdt: "America/Los_Angeles",
  pst: "America/Los_Angeles",
  pt: "America/Los_Angeles",
  uk: "Europe/London",
  utc: "UTC",
  z: "UTC",
};

/** City words people put after a time ("10am london time"). */
export const CITY_ZONES: Record<string, string> = {
  berlin: "Europe/Berlin",
  chicago: "America/Chicago",
  denver: "America/Denver",
  "hong kong": "Asia/Hong_Kong",
  india: "Asia/Kolkata",
  la: "America/Los_Angeles",
  london: "Europe/London",
  "los angeles": "America/Los_Angeles",
  ny: "America/New_York",
  nyc: "America/New_York",
  paris: "Europe/Paris",
  perth: "Australia/Perth",
  rome: "Europe/Rome",
  sydney: "Australia/Sydney",
  taipei: "Asia/Taipei",
  tokyo: "Asia/Tokyo",
};
// Unicode vulgar fractions decompose into a numerator, fraction slash and
// denominator. Keep the glyph during date tokenization to distinguish dates.
export const VULGAR_FRACTION = "[¼½¾⅐-⅞]";

export function vulgarFractionValue(glyph: string): number {
  const [numerator, denominator] = glyph.normalize("NFKC").split("⁄");
  return Number(numerator) / Number(denominator);
}
