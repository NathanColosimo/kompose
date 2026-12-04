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
  oito: 8,
  one: 1,
  quatro: 4,
  sete: 7,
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
    localized:
      "minut(?:os?|i)|minuten?|мин(?:ута|уты|ут)?|मिनट|دقائق|دقيقة|د|分",
    minutes: 1,
  },
  hour: {
    aliases: ["h", "hr", "hrs"],
    localized:
      "heures?|horas?|stunden?|or[ae](?=\\s|$)|час(?:а|ов)?|घंट[ाे]|ghant[ae]|ساعات?|ساعة",
    minutes: 60,
  },
  day: {
    aliases: ["d"],
    localized: "d[ií]as?|jours?|tage?n?|giorn[oi]|д(?:ень|ня|ней)|दिन|din|يوم",
    minutes: 1440,
  },
  week: {
    aliases: ["w", "wk", "wks"],
    localized:
      "semanas?|semaines?|wochen?|settiman[ae]|недел[яиюь]|सप्ताह|हफ़्त[ाे]|haft[ae]|أسبوع|اسبوع|أسابيع",
    minutes: 10_080,
  },
  month: {
    aliases: ["mo", "mos", "mth", "mths"],
    localized:
      "meses|mes|m[êe]s|mois|monate?n?|mes[ei]|месяц(?:а|ев)?|महीन[ाे]|mahin[ae]|شهر|شهور|أشهر",
    minutes: null,
  },
  year: {
    aliases: ["yr", "yrs"],
    localized:
      "a[ñn]os?|anos?|années?|ans|jahre?n?|ann[oi]|год(?:а|ов)?|лет|साल|वर्ष|سنة|سنوات",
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

const LOCALIZED_UNITS = UNIT_ENTRIES.map(
  ([unit, { localized }]) =>
    [
      new RegExp(`(?<![\\p{L}\\p{M}])(?:${localized})(?![\\p{L}\\p{M}])`, "gu"),
      unit,
    ] as const
);

export function normalizeTimeAmounts(text: string): string {
  let normalized = normalizeRussianAmounts(text)
    .replace(/\bun quart d['’]heure\b/gu, " quarter hour ")
    .replace(/\b(?:une +)?demi[-‑ ]heure\b/gu, " half hour ")
    .replace(/(?<![\p{L}\p{M}])ساعت(?:ين|ان)(?![\p{L}\p{M}])/gu, " 2 hours ");
  for (const [pattern, unit] of LOCALIZED_UNITS) {
    normalized = normalized.replace(pattern, ` ${unit} `);
  }
  return normalized.replace(LOCALIZED_AMOUNT, (word) =>
    String(LOCALIZED_NUMBERS[word])
  );
}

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
  afternoons: "afternoons",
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
  fortnightly: "fortnightly",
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
  weeknights: "weeknights",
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

const RUSSIAN_AMOUNTS = [
  ["один|одному|одна", "one"],
  ["два|двум|две", "two"],
  ["три|тр[её]м", "three"],
  ["четыре|четыр[её]м", "four"],
  ["пять|пяти", "five"],
  ["шесть|шести", "six"],
  ["семь|семи", "seven"],
  ["восемь|восьми", "eight"],
  ["девять|девяти", "nine"],
  ["десять|десяти", "ten"],
  ["одиннадцать|одиннадцати", "eleven"],
  ["двенадцать|двенадцати", "twelve"],
  ["полтор[аы]", "1.5"],
  ["с половиной", "and a half"],
].map(
  ([forms, value]) =>
    [
      new RegExp(`(?<![\\p{L}\\p{M}])(?:${forms})(?![\\p{L}\\p{M}])`, "gu"),
      ` ${value} `,
    ] as const
);

export const CYRILLIC = /\p{Script=Cyrillic}/u;

function normalizeRussianAmounts(text: string): string {
  if (!CYRILLIC.test(text)) {
    return text;
  }
  let normalized = text;
  for (const [pattern, value] of RUSSIAN_AMOUNTS) {
    normalized = normalized.replace(pattern, value);
  }
  return normalized;
}

// A short Latin weekday can also be a person's name or an English word.
const AMBIGUOUS_WEEKDAYS: Record<string, string> = {
  dom: "sunday",
  lun: "monday",
  sab: "saturday",
  sáb: "saturday",
  ven: "friday",
  mar: "tuesday",
  "do.": "thursday",
};
const AMBIGUOUS_WEEKDAY = Object.keys(AMBIGUOUS_WEEKDAYS)
  .map((word) => word.replace(".", "\\."))
  .join("|");
const FOREIGN_WEEKDAY = new RegExp(
  `(?<![\\p{L}\\p{M}])(${AMBIGUOUS_WEEKDAY})\\.?(?= +(?:a la[s]? |às |à |alle |um (?=\\d[^ ]* uhr)|\\d{1,2} *h(?:\\d{2})?\\b))`,
  "gu"
);
const FOREIGN_WEEKDAY_LEAD = new RegExp(
  `(?<![\\p{L}])(?:cada|tous les|ogni|el|este|ce|questo|prossimo|próximo) +(${AMBIGUOUS_WEEKDAY})(?![\\p{L}\\p{M}])`,
  "gu"
);

const HINDI_CONTEXT =
  /[\p{Script=Devanagari}]|\b(?:aaj|parso[n]?|subah|dopahar|shaam|raat|baje|bje|karna|karke|krna|hain|paas|mein|mila lena|kal\s+tak)\b/iu;
const HINDI_RECIPIENT = /(?:^|\s)\S+ ko +(?:kal|call|phone)\b/u;
const KAL = /(?<![\p{L}\p{M}])kal(?![\p{L}\p{M}])/giu;

export function withHinglishContext(phrase: string, context = phrase): string {
  return HINDI_CONTEXT.test(context) || HINDI_RECIPIENT.test(context)
    ? phrase.replace(KAL, "tomorrow")
    : phrase;
}

export function normalizeAmbiguousWeekdays(phrase: string): string {
  const weekday = (word: string) => lookup(AMBIGUOUS_WEEKDAYS, word) ?? word;
  return phrase
    .replace(FOREIGN_WEEKDAY, (_match, word: string) => weekday(word))
    .replace(
      FOREIGN_WEEKDAY_LEAD,
      (match, word: string) => match.slice(0, -word.length) + weekday(word)
    );
}

// Number words used by duration normalization.
const GERMAN_NUMBERS: Record<string, number> = {
  acht: 8,
  drei: 3,
  eins: 1,
  elf: 11,
  fünf: 5,
  neun: 9,
  sechs: 6,
  sieben: 7,
  vier: 4,
  zehn: 10,
  zwei: 2,
  zwölf: 12,
};

const ROMANCE_NUMBERS: Record<string, number> = {
  cinco: 5,
  cinq: 5,
  cinque: 5,
  cuatro: 4,
  deux: 2,
  diez: 10,
  dez: 10,
  dieci: 10,
  dix: 10,
  doce: 12,
  dois: 2,
  dos: 2,
  due: 2,
  duas: 2,
  huit: 8,
  nove: 9,
  nueve: 9,
  ocho: 8,
  once: 11,
  otto: 8,
  quatre: 4,
  quattro: 4,
  seis: 6,
  sei: 6,
  siete: 7,
  sette: 7,
  sept: 7,
  six: 6,
  tre: 3,
  tres: 3,
  trois: 3,
  três: 3,
  una: 1,
  uma: 1,
  une: 1,
  undici: 11,
};

/** Localized quantities are only numbers when they qualify a time unit. */
const LOCALIZED_NUMBERS: Record<string, number> = {
  ...GERMAN_NUMBERS,
  ...ROMANCE_NUMBERS,
  ein: 1,
  eine: 1,
  einem: 1,
  einen: 1,
  einer: 1,
  un: 1,
  um: 1,
  uno: 1,
  venti: 20,
};
const LOCALIZED_AMOUNT = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${Object.keys(LOCALIZED_NUMBERS).join("|")})(?=\\s+(?:${UNIT_WORD_PATTERN})(?![\\p{L}\\p{M}\\d]))`,
  "gu"
);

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

/** Decimal digits that NFKC leaves in their original script. */
export function normalizeDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹०-९]/gu, (digit) =>
    String(
      digit >= "०" ? digit.charCodeAt(0) - 0x9_66 : digit.charCodeAt(0) % 16
    )
  );
}

export function vulgarFractionValue(glyph: string): number {
  const [numerator, denominator] = glyph.normalize("NFKC").split("⁄");
  return Number(numerator) / Number(denominator);
}
