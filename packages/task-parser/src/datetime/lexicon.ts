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

export const APPROXIMATE_CLOCK_CUES = ["around", "about"];
export const CLOCK_CUES = [
  "at",
  ...APPROXIMATE_CLOCK_CUES,
  "by",
  "before",
  "after",
  "from",
  "between",
  "@",
];
export const OFFSET_LEADS = ["in", "within", "after"];
export const OFFSET_TAIL = {
  single: "later",
  preposition: "from|after",
  anchor: "now|today",
};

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

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.entries widens the keys to string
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
  before: "b4",
  birthday: "bday",
  day: "dya dayy",
  dinner: "dinnertime supper",
  each: "ea",
  eod: "cob",
  evening: "evng",
  evenings: "eves",
  every: "ev evry",
  "every day": "everyday",
  "father day": "fathersday",
  fortnightly: "fortnightly",
  friday: "frii",
  lunch: "lunchtime",
  mondays: "mons",
  morning: "mornin morn mrng",
  mornings: "morns",
  "mother day": "mothersday",
  "new year": "newyears newyear",
  next: "nxt",
  night: "nite",
  nights: "nites",
  noon: "noonish midday",
  oclock: "o'clock",
  other: "othr",
  patrick: "paddy paddys",
  september: "sept",
  through: "thru",
  thursday: "thur thurs thr",
  today: "2day tdy",
  tomorrow:
    "2mrw 2mro 2mrow 2moro 2morow 2morro 2morrow tmr tmrrw tmrw tmw tmro tmrow tmoro tomo tomorow tomoz tom",
  tonight: "2nite 2night 2nyt tonite tnite",
  tuesday: "tues",
  until: "til till untill",
  valentine: "vday",
  wednesday: "weds",
  weekend: "wknd wkend",
  weekends: "wkends wknds",
  weekly: "wkly",
  yearly: "annually",
};

/** Shorthand and common misspellings, to their canonical word(s). */
export const ALIASES: Record<string, string> = {
  ...Object.fromEntries(
    [...MONTHS, ...WEEKDAYS].map((name) => [name.slice(0, 3), name])
  ),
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

/** Region abbreviations can follow a clock directly. City names need "in" or "time". */
export const ZONES: Record<string, { zone: string; city: boolean }> = {};
for (const [zone, abbreviations, cities] of [
  ["America/Anchorage", "akdt akst", ""],
  ["America/Chicago", "cdt cst central ct", "chicago"],
  ["America/Denver", "mdt mountain mst mt", "denver"],
  ["America/Los_Angeles", "pacific pdt pst pt", "la|los angeles"],
  ["America/New_York", "eastern edt est et", "ny|nyc"],
  ["Asia/Hong_Kong", "", "hong kong"],
  ["Asia/Kolkata", "ist", "india"],
  ["Asia/Taipei", "", "taipei"],
  ["Asia/Tokyo", "jst", "tokyo"],
  ["Australia/Perth", "", "perth"],
  ["Australia/Sydney", "aedt aest", "sydney"],
  ["Europe/Berlin", "", "berlin"],
  ["Europe/London", "bst uk", "london"],
  ["Europe/Moscow", "msk", ""],
  ["Europe/Paris", "cest cet", "paris"],
  ["Europe/Rome", "", "rome"],
  ["Pacific/Honolulu", "hst", ""],
  ["UTC", "gmt utc z", ""],
] as const) {
  for (const name of abbreviations.split(" ")) {
    if (name) {
      ZONES[name] = { zone, city: false };
    }
  }
  for (const name of cities.split("|")) {
    if (name) {
      ZONES[name] = { zone, city: true };
    }
  }
}

// Unicode vulgar fractions decompose into a numerator, fraction slash and
// denominator. Keep the glyph during date tokenization to distinguish dates.
export const VULGAR_FRACTION = "[¼½¾⅐-⅞]";

export function vulgarFractionValue(glyph: string): number {
  const [numerator, denominator] = glyph.normalize("NFKC").split("⁄");
  return Number(numerator) / Number(denominator);
}
