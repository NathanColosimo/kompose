/**
 * Words of date phrases: canonical English forms, the shorthand and
 * misspellings people type, and other languages mixed into English tasks.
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

// Month names are ordered against MONTHS. Shared spellings (e.g. abril) need
// only one entry. Russian entries include the forms used in calendar dates.
const RUSSIAN_MONTHS = [
  ["январ(?:[ьяюе]|ём)", "yanvarya|yanvar"],
  ["феврал(?:[ьяюе]|ём)", "fevralya|fevral"],
  ["март(?:[ауе]|ом)?", "marta|mart"],
  ["апрел(?:[ьяюе]|ем)", "aprelya|aprel"],
  ["ма(?:[йяюе]|ем)", "maya|mayya"],
  ["июн(?:[ьяюе]|ем)", "iyunya|iyun|ijunya"],
  ["июл(?:[ьяюе]|ем)", "iyulya|iyul|ijulya"],
  ["август(?:[ауе]|ом)?", "avgusta|avgust"],
  ["сентябр(?:[ьяюе]|ём)", "sentyabrya|sentyabr"],
  ["октябр(?:[ьяюе]|ём)", "oktyabrya|oktyabr"],
  ["ноябр(?:[ьяюе]|ём)", "noyabrya|noyabr"],
  ["декабр(?:[ьяюе]|ём)", "dekabrya|dekabr"],
] as const;

const LOCALIZED_MONTHS = [
  "enero|janeiro|janvier|januar|gennaio|जनवरी|जनुअरी|يناير|كانون الثاني",
  "febrero|fevereiro|f[ée]vrier|februar|febbraio|फ़रवरी|फरवरी|فبراير|شباط",
  "marzo|mar[çc]o|(?<=\\d )mars|mars(?= +\\d)|m[äa]rz|मार्च|مارس|آذار",
  "abril|avril|aprile|अप्रैल|أبريل|ابريل|نيسان",
  "mayo|maio|mai|maggio|मई|مايو|أيار",
  "junio|junho|juin|juni|giugno|जून|يونيو|حزيران",
  "julio|julho|juillet|juli|luglio|जुलाई|يوليو|تموز",
  "agosto|ao[ûu]t|अगस्त|أغسطس|اغسطس|آب",
  "septiembre|setiembre|setembro|(?<=\\d de )set|septembre|september|settembre|सितंबर|सितम्बर|سبتمبر|أيلول",
  "octubre|outubro|octobre|oktober|ottobre|अक्टूबर|أكتوبر|اكتوبر|تشرين الأول",
  "noviembre|novembro|novembre|नवंबर|नवम्बर|نوفمبر|تشرين الثاني",
  "diciembre|dic|dezembro|dez|d[ée]cembre|dezember|dicembre|दिसंबर|दिसम्बर|ديسمبر|كانون الأول",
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
const DEVANAGARI = /\p{Script=Devanagari}/u;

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

const RUSSIAN_WEEKDAYS = [
  "понедельник(?:а|у|е|ом|ам|и)?|пн|ponedelnik(?:am)?",
  "вторник(?:а|у|е|ом|ам|и)?|вт|vtornik(?:am)?",
  "сред(?:а|у|ы|е|ой|ам)|ср|sred(?:a|am)",
  "четверг(?:а|у|е|ом|ам|и)?|чт|chetverg(?:am)?",
  "пятниц(?:а|у|ы|е|ей|ам)|пятничн(?:ый|ую|ой|ым|ые)|пт|pyatnitse|pyatnitsa(?:m)?",
  "суббот(?:а|у|ы|е|ой|ам)|субботн(?:ий|яя|юю|ей|им)|сб|subbota(?:m)?",
  "воскресень(?:е|я|ю|ем|ям)|вс|voskresen(?:ye|yam|iyam)",
];

const ARABIC_WEEKDAYS = [
  "الا?ثنين|[إا]ثنين|الإثنين",
  "الثلاثاء|ثلاثاء",
  "(?:ال)?[أا]ربعاء",
  "(?:ال)?خميس",
  "(?:ال)?جمعة",
  "(?:ال)?سبت",
  "(?:ال)?[أا]حد",
];

const RUSSIAN_ALTERNATE_WEEKDAY = `(?:по|po) +(${RUSSIAN_WEEKDAYS.join("|")}) +(?:через неделю|cherez nedelyu)`;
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

const HINDI_HOURS = [
  "एक|ek",
  "दो|do",
  "तीन|teen|tin",
  "चार|chaar|char",
  "पाँच|पांच|paanch|panch",
  "छह|छः|छ|chhah|chhe|che",
  "सात|saat|sat",
  "आठ|aath|ath",
  "नौ|nau|nav",
  "दस|das",
  "ग्यारह|gyaarah|gyarah|giyarah",
  "बारह|baarah|barah",
];
const HINDI_CLOCK_MARK = "बजे?|baje|bje";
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

/**
 * Translate the lowercased phrase before tokenizing, in array order.
 * Keep overlapping phrases before the words they contain.
 */
export const TRANSLATIONS: [string, string][] = [
  // Phrases shared by several languages, or that would be split by later words.
  [
    "a cada duas semanas|cada dos semanas|toutes les deux semaines|ogni due settimane|alle zwei wochen",
    " every 2 weeks ",
  ],
  ["a cada", " every "],
  [
    "a primera hora|primera hora|à primeira hora|de premi[èe]re heure|a prima ora|als erstes",
    " first thing ",
  ],
  [
    "despu[ée]s de comer|despu[ée]s del almuerzo|dopo pranzo|depois do almo[çc]o|nach dem mittagessen|apr[èe]s le d[ée]jeuner",
    " after lunch ",
  ],
  [
    "antes de comer|antes del almuerzo|prima di pranzo|antes do almo[çc]o|vor dem mittagessen|avant le d[ée]jeuner",
    " before lunch ",
  ],
  [
    "(?<!\\d *)am(?= +(?:montags?|dienstags?|mittwochs?|donnerstags?|freitags?|samstags?|sonntags?|ersten|zweiten|dritten|vierten|letzten|\\d{1,2}\\.))",
    " on ",
  ],
  ["ersten|erste|erster", " first "],
  ["zweiten|zweite", " second "],
  ["dritten|dritte", " third "],
  ["vierten|vierte", " fourth "],
  ["letzten|letzte", " last "],
  ["im monat", " of the month "],
  // Spanish
  ["pasado ma[ñn]ana", " day after tomorrow "],
  ["de lunes a viernes", " weekdays "],
  ["(?:la )?semana que viene|la pr[óo]xima semana", " next week "],
  ["(?:el )?mes que viene|el pr[óo]ximo mes", " next month "],
  ["fin de semana", " weekend "],
  ["por la ma[ñn]ana|de la ma[ñn]ana", " morning "],
  ["por la tarde|de la tarde", " afternoon "],
  ["por la noche|de la noche", " night "],
  ["esta tarde", " this afternoon "],
  ["esta noche", " tonight "],
  ["todos los d[íi]as", " every day "],
  ["todos los|todas las|cada", " every "],
  ["ma[ñn]ana", " tomorrow "],
  ["hoy", " today "],
  ["ayer", " yesterday "],
  ["mediod[íi]a", " noon "],
  ["medianoche", " midnight "],
  ["a las|a la|las(?= \\d)", " at "],
  ["este|esta", " this "],
  ["que viene|pr[óo]ximo|pr[óo]xima", " next "],
  ["antes del?", " by "],
  ["despu[ée]s del?", " after "],
  ["lunes", " monday "],
  ["martes", " tuesday "],
  ["mi[ée]rcoles|mi[ée]", " wednesday "],
  ["jueves|jue", " thursday "],
  ["viernes|vie", " friday "],
  ["s[áa]bados?", " saturday "],
  ["domingos?", " sunday "],
  // Portuguese
  ["depois de amanh[ãa]", " day after tomorrow "],
  ["acci[oó]n de gracias|ac?[cç][aã]o de gra[cç]as", " thanksgiving "],
  ["nochebuena", " christmas eve "],
  ["semana que vem|pr[óo]xima semana", " next week "],
  ["m[êe]s que vem", " next month "],
  ["todos os dias", " every day "],
  ["todos os|todas as", " every "],
  ["d[ea] manh[ãa]", " morning "],
  ["à tarde|da tarde", " afternoon "],
  ["à noite|da noite", " night "],
  ["amanh[ãa]|amnh", " tomorrow "],
  ["hoje|hj", " today "],
  ["ontem", " yesterday "],
  ["às", " at "],
  ["meio-dia", " noon "],
  ["até(?: a| o)?", " by "],
  ["segunda(?:-feira)?s?|seg\\.", " monday "],
  ["ter[çc]a(?:-feira)?s?|ter\\.", " tuesday "],
  ["quarta(?:-feira)?s?|qua\\.", " wednesday "],
  ["quinta(?:-feira)?s?|qui\\.", " thursday "],
  ["sexta(?:-feira)?s?|sex\\.", " friday "],
  ["na pr[óo]xima|no pr[óo]ximo", " next "],
  // French
  ["apr[èe]s-demain", " day after tomorrow "],
  ["no[ëe]l", " christmas "],
  ["aujourd['’]hui", " today "],
  ["la semaine prochaine|semaine prochaine", " next week "],
  ["le mois prochain", " next month "],
  ["(?:le )?week-end prochain", " next weekend "],
  ["ce week-end|le week-end", " weekend "],
  ["ce soir", " tonight "],
  ["ce matin", " this morning "],
  ["cet apr[èe]s-midi", " this afternoon "],
  ["demain|dmn", " tomorrow "],
  ["hier", " yesterday "],
  ["apr[èe]s-midi", " afternoon "],
  ["matin|mat", " morning "],
  ["soir", " evening "],
  ["nuit", " night "],
  ["midi", " noon "],
  ["minuit", " midnight "],
  ["chaque|tous les|toutes les", " every "],
  ["prochaine?", " next "],
  ["avant(?: le| la)?", " by "],
  ["lundi", " monday "],
  ["mardi", " tuesday "],
  ["mercredi|mer", " wednesday "],
  ["jeudi|jeu", " thursday "],
  ["vendredi", " friday "],
  ["samedi|sam", " saturday "],
  ["dimanche|dim", " sunday "],
  ["à", " at "],
  // German
  ["heute abend", " tonight "],
  ["heute morgen|heute fr[üu]h", " this morning "],
  ["[üu]bermorgen", " day after tomorrow "],
  ["n[äa]chste woche", " next week "],
  ["n[äa]chsten monat", " next month "],
  ["morgen fr[üu]h", " tomorrow morning "],
  ["heute", " today "],
  ["gestern", " yesterday "],
  ["morgen", " tomorrow "],
  ["diese[rmns]?", " this "],
  ["nachmittags?", " afternoon "],
  ["vormittags?", " morning "],
  ["abends?", " evening "],
  ["mittags?", " noon "],
  ["fr[üu]h", " morning "],
  ["jeden|jede|jedes", " every "],
  ["n[äa]chsten|n[äa]chste|n[äa]chster|kommenden", " next "],
  ["montags?|(?<=^ |next |this )mo\\.", " monday "],
  ["dienstags?|di\\.", " tuesday "],
  ["mittwochs?|mi\\.", " wednesday "],
  ["donnerstags?", " thursday "],
  ["freitags?|fr\\.", " friday "],
  ["samstags?|sa\\.", " saturday "],
  ["sonntags?|so\\.", " sunday "],
  ["bis(?: zum| zur)?", " by "],
  ["nach dem|nach der", " after "],
  ["uhr", " oclock "],
  [
    "um(?= +(?:\\d{1,2}(?:[.:]\\d{2})? +oclock|halb|ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf))",
    " at ",
  ],
  // Italian
  ["dopodomani", " day after tomorrow "],
  [
    "la settimana prossima|settimana prossima|la prossima settimana",
    " next week ",
  ],
  ["il mese prossimo", " next month "],
  ["stasera", " tonight "],
  ["stamattina", " this morning "],
  ["domani", " tomorrow "],
  ["oggi", " today "],
  ["ieri", " yesterday "],
  ["quest[oa]", " this "],
  ["mattina", " morning "],
  ["pomeriggio", " afternoon "],
  ["sera", " evening "],
  ["notte", " night "],
  ["mezzogiorno", " noon "],
  ["ogni giorno", " every day "],
  ["ogni", " every "],
  ["prossimo|prossima", " next "],
  ["entro(?: il| la)?", " by "],
  ["dopo(?: il| la)?", " after "],
  ["alle|all['’]", " at "],
  ["luned[ìi]", " monday "],
  ["marted[ìi]", " tuesday "],
  ["mercoled[ìi]", " wednesday "],
  ["gioved[ìi]|gio", " thursday "],
  ["venerd[ìi]", " friday "],
  ["sabato", " saturday "],
  ["domenica", " sunday "],
  // Russian, including case forms in dates and transliterated shorthand.
  ["по москве|по московскому времени|мск", " msk "],
  [
    "китайск(?:ий|ого) нов(?:ый|ого) год(?:а)?|chinese new year",
    " lunar new year ",
  ],
  [
    `po(?= +\\d{1,2} +(?:${RUSSIAN_MONTHS.map(([, latin]) => latin).join("|")})(?![\\p{L}]))`,
    " through ",
  ],
  ["по будням", " weekdays "],
  // An alternating week uses the same weekday forms as an ordinary repeat.
  [RUSSIAN_ALTERNATE_WEEKDAY, " every other $1 "],
  [`(?:по|po) +(${RUSSIAN_WEEKDAYS.join("|")})`, " every $1 "],
  ["после обеда", " after lunch "],
  ["с утра", " this morning "],
  ["утру", " morning "],
  ["утром|утра", " morning "],
  ["вечером|вечера|вечер", " evening "],
  ["дн[её]м", " afternoon "],
  ["ночью|ночи|ночь", " night "],
  ["послезавтра", " day after tomorrow "],
  ["завтра|завтрашн(?:ему|ей|ий|яя|ее|его|юю)", " tomorrow "],
  ["сегодня", " today "],
  ["вчера", " yesterday "],
  ["следующ(?:ий|ая|ее|его|ую|ем|ей)|ближайш(?:ий|ая|ую)", " next "],
  ["эт(?:от|а|у|ой|ом|о)(?= +[а-яё])", " this "],
  ...WEEKDAYS.map<[string, string]>((day, index) => [
    RUSSIAN_WEEKDAYS[index] ?? "",
    ` ${day} `,
  ]),
  ["кажд(?:ый|ая|ое|ую|ые)", " every "],
  ["ежедневно", " daily "],
  ["еженедельно", " weekly "],
  ["ежемесячно", " monthly "],
  ["ежеквартально", " quarterly "],
  [
    "(?:часам )?к(?= +(?!monday|tuesday|wednesday|thursday|friday|saturday|sunday))",
    " at ",
  ],
  ["в(?= +(?:\\d|[а-яё]))", " at "],
  ["после|posle", " after "],
  // Hindi and Hinglish: kal and parso use the future sense for a task.
  ["आज|aaj", " today "],
  ["बीता कल", " yesterday "],
  ["दिवाली|दीपावली|deepavali|deepawali", " diwali "],
  ["कल", " tomorrow "],
  ["परसों|परसो|parso[n]?", " day after tomorrow "],
  ["अगल(?:ा|ी|े)|agl[aei]", " next "],
  ["इस", " this "],
  ["सुबह|subah", " morning "],
  ["दोपहर|dopahar", " afternoon "],
  ["शाम|shaam", " evening "],
  ["रात|raat", " night "],
  ["लगातार", " consecutive "],
  ...HINDI_HOURS.map<[string, string]>((forms, index) => [
    `(?:${forms})(?= +(?:${HINDI_CLOCK_MARK})(?![\\p{L}\\p{M}]))|(?<=consecutive )(?:${forms
      .split("|")
      .filter((form) => DEVANAGARI.test(form))
      .join("|")})`,
    String(index + 1),
  ]),
  [`(?<=\\d +)(?:${HINDI_CLOCK_MARK})`, " oclock "],
  ["के आसपास", " ish "],
  ["सोमवार|somvaar|somvar", " monday "],
  ["मंगलवार|mangalvaar|mangalvar", " tuesday "],
  ["बुधवार|budhvaar|budhvar|budhwar", " wednesday "],
  ["गुरुवार|गुरूवार|guruvaar|guruvar|guruwar", " thursday "],
  ["शुक्रवार|shukravaar|shukravar|shukrawar", " friday "],
  ["शनिवार|shanivaar|shanivar|shaniwar", " saturday "],
  ["रविवार|ravivaar|ravivar|raviwar", " sunday "],
  ["महीने के अंत", " end of month "],
  ["रोज़|रोज|roz", " daily "],

  ["हर|har", " every "],
  ["तिमाही|timahi", " quarter "],
  // Arabic weekdays, local time markers, and date units.
  ...WEEKDAYS.map<[string, string]>((day, index) => [
    `(?:(?:يوم )?(?:${ARABIC_WEEKDAYS[index]}))`,
    ` ${day} `,
  ]),
  ["(?:يوم )?(\\d{1,2}) من كل شهر", " the $1th of every month "],
  ["بعد غد", " day after tomorrow "],
  ["بكرة|غدًا|غداً|غدا|غد", " tomorrow "],
  ["(?:هذا )?الصباح|صباح(?:ا|ًا|اً)?", " morning "],
  ["بعد (?:ال)?ظهر", " afternoon "],
  ["(?:هذا )?المساء|مساءً?", " evening "],
  ["الظهر|ظهر(?:ا|ًا|اً)", " noon "],
  ["(?<=\\d) *ص", " am "],
  ["(?<=\\d) *م", " pm "],
  ["كل", " every "],
  ["ربع سنة", " quarter "],
  ["낼", " tomorrow "],
  ...MONTHS.map<[string, string]>((month, index) => [
    [
      LOCALIZED_MONTHS[index],
      RUSSIAN_MONTHS[index]?.[0],
      `(?<=\\d +)(?:${RUSSIAN_MONTHS[index]?.[1]})`,
    ].join("|"),
    ` ${month} `,
  ]),
  ["trimestres?|quartale?n?|квартал(?:а|ов)?", " quarter "],
  ["diari[ao]mente|quotidiennement|t[äa]glich|giornalmente", " daily "],
  ["semanalmente|hebdomadaire|w[öo]chentlich|settimanalmente", " weekly "],
  [
    "mensualmente|mensalmente|mensuel(?:lement)?|monatlich|mensilmente",
    " monthly ",
  ],
  ["trimestralmente|trimestriel(?:lement)?|viertelj[äa]hrlich", " quarterly "],
];

/** Japanese, matched without word boundaries. */
export const JAPANESE: [RegExp, string][] = [
  [/大晦日/gu, " nye "],
  [/平日(?:だけ)?/gu, " weekdays "],
  [/毎月末/gu, " the last day of every month "],
  [/月末/gu, " end of month "],
  [
    /来月の?第(?<ordinal>\d)(?<weekday>[月火水木金土日])曜日?/gu,
    " the $1th $2曜 of next month ",
  ],
  [
    /毎月第(?<ordinal>\d)(?<weekday>[月火水木金土日])曜日?/gu,
    " every $1th $2曜 of the month ",
  ],
  [/(?<month>\d{1,2})月(?<day>\d{1,2})日/gu, " $1/$2 "],
  [/第(?<ordinal>\d)/gu, " the $1th "],
  [/明後日/gu, " day after tomorrow "],
  [/明日|あした/gu, " tomorrow "],
  [/今日|きょう/gu, " today "],
  [/今夜|今晩/gu, " tonight "],
  [/今朝/gu, " this morning "],
  [/再来週/gu, " week after next "],
  [/来週/gu, " next week "],
  [/来月/gu, " next month "],
  [/今週/gu, " this week "],
  [/週末/gu, " weekend "],
  [/毎日/gu, " every day "],
  [/毎朝/gu, " every morning "],
  [/毎晩|毎夜/gu, " every night "],
  [/毎週/gu, " every "],
  [/毎月/gu, " every month "],
  [/毎年/gu, " every year "],
  [/月曜日?/gu, " monday "],
  [/火曜日?/gu, " tuesday "],
  [/水曜日?/gu, " wednesday "],
  [/木曜日?/gu, " thursday "],
  [/金曜日?/gu, " friday "],
  [/土曜日?/gu, " saturday "],
  [/日曜日?/gu, " sunday "],
  [/午前/gu, " morning "],
  [/午後/gu, " afternoon "],
  [/夕方/gu, " evening "],
  [/朝/gu, " morning "],
  [/夜/gu, " night "],
  [/昼/gu, " noon "],
  [/までに|まで/gu, " by "],
  [/[のにでから、。]/gu, " "],
];

/** German "halb drei" is 2:30; its number words. */
export const GERMAN_HOURS: Record<string, number> = {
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

/** Spanish, Italian, French and Portuguese clock hours ("a las cinco"). */
export const ROMANCE_HOURS: Record<string, number> = {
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
  ...GERMAN_HOURS,
  ...ROMANCE_HOURS,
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
