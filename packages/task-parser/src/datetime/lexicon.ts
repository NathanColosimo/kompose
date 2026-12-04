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

export const WEEKDAYS =
  "monday tuesday wednesday thursday friday saturday sunday".split(" ");

export const MONTHS =
  "january february march april may june july august september october november december".split(
    " "
  );

/** Day parts and the hour a task in them starts. */
export const DAY_PARTS = { afternoon: 13, evening: 18, morning: 9, night: 20 };
export type DayPart = keyof typeof DAY_PARTS;

const CARDINALS =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " "
  );
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

export const NUMBER_WORDS: Record<string, number> = {
  ...Object.fromEntries(CARDINALS.map((word, index) => [word, index])),
  ...Object.fromEntries(TENS.map((word, index) => [word, (index + 2) * 10])),
  a: 1,
  an: 1,
  couple: 2,
  few: 3,
};

export const HYPHENATED_CARDINAL = new RegExp(
  `\\b(${TENS.join("|")})-(${CARDINALS.slice(1, 10).join("|")})\\b`,
  "gu"
);

export const QUARTER_WORDS = ["quarter", "quarters"];
export const FRACTION_WORDS: Record<string, number> = {
  half: 0.5,
  ...Object.fromEntries(QUARTER_WORDS.map((word) => [word, 0.25])),
};

const ORDINAL_LIST =
  "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(
    " "
  );
export const ORDINAL_WORDS: Record<string, number> = {
  ...Object.fromEntries(ORDINAL_LIST.map((word, index) => [word, index + 1])),
  last: -1,
  thirtieth: 30,
};

/** Calendar and elapsed units shared by date and duration readers. */
export const TIME_UNITS = {
  minute: { aliases: ["m", "min", "mins", "mn"], minutes: 1 },
  hour: { aliases: ["h", "hr", "hrs"], minutes: 60 },
  day: { aliases: ["d"], minutes: 1440 },
  week: { aliases: ["w", "wk", "wks"], minutes: 10_080 },
  month: { aliases: ["mo", "mos", "mth", "mths"], minutes: null },
  year: { aliases: ["yr", "yrs"], minutes: null },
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

const SHORTHANDS = {
  afternoon: "aft arvo aftn",
  april: "apr",
  august: "aug",
  before: "b4",
  birthday: "bday",
  day: "dya",
  december: "dec",
  dinner: "dinnertime supper",
  each: "ea",
  eod: "cob",
  evening: "evng",
  evenings: "eves",
  every: "ev evry",
  "every day": "everyday",
  "father day": "fathersday",
  february: "feb",
  fortnightly: "fortnightly",
  friday: "fri frii",
  january: "jan",
  july: "jul",
  june: "jun",
  lunch: "lunchtime",
  march: "mar",
  monday: "mon",
  mondays: "mons",
  morning: "mornin morn mrng",
  mornings: "morns",
  "mother day": "mothersday",
  "new year": "newyears newyear",
  next: "nxt",
  night: "nite",
  nights: "nites",
  noon: "noonish midday",
  november: "nov",
  oclock: "o'clock",
  october: "oct",
  other: "othr",
  patrick: "paddy paddys",
  saturday: "sat",
  september: "sep sept",
  sunday: "sun",
  through: "thru",
  thursday: "thu thur thurs thr",
  today: "2day tdy",
  tomorrow:
    "2mrw 2mro 2mrow 2moro 2morow 2morro 2morrow tmr tmrrw tmrw tmw tmro tmrow tmoro tomo tomorow tomoz tom",
  tonight: "2nite 2night 2nyt tonite tnite",
  tuesday: "tues tue",
  until: "til till untill",
  valentine: "vday",
  wednesday: "wed weds",
  weekend: "wknd wkend",
  weekends: "wkends wknds",
  weekly: "wkly",
  yearly: "annually",
};

/** Shorthand and common misspellings, to their canonical word(s). */
export const ALIASES: Record<string, string> = {
  ...Object.fromEntries(
    UNIT_ENTRIES.flatMap(([unit, { aliases }]) =>
      aliases
        .filter((alias) => alias.length > 1 || alias === "h")
        .map((alias) => [alias, alias.endsWith("s") ? `${unit}s` : unit])
    )
  ),
  ...Object.fromEntries(
    Object.entries(SHORTHANDS).flatMap(([word, aliases]) =>
      aliases.split(" ").map((alias) => [alias, word])
    )
  ),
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

// Abbreviations name the region, including its daylight saving rules.
export const ZONES: Record<string, string> = Object.fromEntries(
  Object.entries({
    "America/Anchorage": "akdt akst",
    "America/Chicago": "cdt cst central ct",
    "America/Denver": "mdt mountain mst mt",
    "America/Los_Angeles": "pacific pdt pst pt",
    "America/New_York": "eastern edt est et",
    "Asia/Kolkata": "ist",
    "Asia/Tokyo": "jst",
    "Australia/Sydney": "aedt aest",
    "Europe/London": "bst uk",
    "Europe/Moscow": "msk",
    "Europe/Paris": "cest cet",
    "Pacific/Honolulu": "hst",
    UTC: "gmt utc z",
  }).flatMap(([zone, names]) => names.split(" ").map((name) => [name, zone]))
);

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
