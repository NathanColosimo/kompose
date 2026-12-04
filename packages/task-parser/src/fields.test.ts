import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { resolveFields } from "./fields";
import { createTaskParser } from "./parser";
import type { TaskRecurrence } from "./recurrence";
import { parseMarkup } from "./spans";
import { shippedWeights } from "./test-fixtures";

const now = Temporal.ZonedDateTime.from(
  "2026-10-23T10:00:00-04:00[America/New_York]"
);

function fields(marked: string, at = now) {
  const { spans, text } = parseMarkup(marked);
  const result = resolveFields({ now: at, spans, text });
  return {
    ...result,
    dueDate: result.dueDate?.toString() ?? null,
    startDate: result.startDate?.toString() ?? null,
    startTime: result.startTime?.toString() ?? null,
  };
}

describe("resolveFields", () => {
  test("a full task", () => {
    expect(
      fields(
        "[F:remind me to] [T:call mom about the trip] [S:tmrw at 4] for [M:30 min], [D:ask her to bring passports] [G:#family]"
      )
    ).toEqual({
      description: "Ask her to bring passports",
      dueDate: null,
      durationMinutes: 30,
      links: [],
      recurrence: null,
      startDate: "2026-10-24",
      startTime: "16:00:00",
      title: "Call mom about the trip",
    });
  });

  test("joins an interrupted title", () => {
    const result = fields("[T:call] [S:tomorrow] [T:the landlord]");
    expect(result.title).toBe("Call the landlord");
    expect(result.startDate).toBe("2026-10-24");
  });

  test("a split description keeps its punctuation", () => {
    const result = fields(
      "[T:fix the totals] — [D:formula skips row 28]; [D:check tab 3], [D:ask Sam] and [D:send it]"
    );
    expect(result.description).toBe(
      "Formula skips row 28; check tab 3, ask Sam and send it"
    );
  });

  test("drops a leading 'to' left by the filler", () => {
    expect(fields("[F:remind me] [T:to ask Maya for the folder]").title).toBe(
      "Ask Maya for the folder"
    );
    expect(fields("[T:to do list]").title).toBe("To do list");
  });

  test("drops linking words left where a span was cut out", () => {
    expect(fields("[T:stretch for] [M:10 minutes]").title).toBe("Stretch");
    expect(fields("[T:check in] [S:tomorrow]").title).toBe("Check in");
  });

  test("of two dated start pieces, the first wins", () => {
    const result = fields(
      "[T:call the church office] [S:monday morning] to [D:confirm I can cover the desk] [S:november 4]"
    );
    expect(result.startDate).toBe("2026-10-26");
    const split = fields(
      "[T:order calf feed] [S:tomorrow] after the round, about [S:half nine]"
    );
    expect(split.startTime).toBe("09:30:00");
  });

  test.each([
    [
      "[T:descale bottle sterilizer] [R:every 4 weeks] from [S:Saturday] [S:Nov 7 at 8pm]",
      "2026-11-01T08:15:00-05:00[America/New_York]",
      "2026-11-07",
      "20:00:00",
      null,
    ],
    [
      "[T:ask the Millers for their statements] before [U:our review] [U:next Wednesday]",
      "2026-12-31T16:45:00-08:00[America/Los_Angeles]",
      null,
      null,
      "2027-01-06",
    ],
    [
      "[T:call Mrs Patel] [S:after the last visit] [S:today around five fifteen]",
      "2026-10-31T23:30:00-04:00[America/New_York]",
      "2026-10-31",
      "17:15:00",
      null,
    ],
    [
      "[T:grab oat milk] before [U:my] [U:6am open friday], [D:can go after class] [S:thurs]",
      "2027-11-25T06:00:00-05:00[America/New_York]",
      "2027-11-25",
      null,
      "2027-11-26",
    ],
    [
      "[T:send Martin a follow-up] before [U:our review] [U:next Thursday]",
      "2026-12-31T16:45:00-08:00[America/Los_Angeles]",
      null,
      null,
      "2027-01-07",
    ],
  ])("joins adjacent schedule pieces in %p", (marked, at, start, time, due) => {
    const result = fields(marked, Temporal.ZonedDateTime.from(at));
    expect([result.startDate, result.startTime, result.dueDate]).toEqual([
      start,
      time,
      due,
    ]);
  });

  test("a date and clock can be joined by a linking word", () => {
    const result = fields("[T:meet] [S:Saturday Nov 7] at [S:8pm]");
    expect([result.startDate, result.startTime]).toEqual([
      "2026-11-07",
      "20:00:00",
    ]);
  });

  test("resolves a deadline with a split prefix", () => {
    expect(fields("[T:finish timesheet] due [U:on] [U:the 1st]").dueDate).toBe(
      "2026-11-01"
    );
  });

  test("a spoken deadline correction keeps the second deadline", () => {
    const result = fields(
      "[T:send the quote] by [U:thursday] [F:no sorry] by [U:friday]"
    );
    expect(result.dueDate).toBe("2026-10-23");
  });

  test("a business-day offset stays a one-off start", () => {
    const result = fields("[T:check the meter] [S:in two business days]");
    expect([result.startDate, result.recurrence]).toEqual(["2026-10-27", null]);
  });

  test("a spelled-out duration range has no start time", () => {
    const result = fields("[T:practice chords] for [M:ten to fifteen minutes]");
    expect([
      result.durationMinutes,
      result.startDate,
      result.startTime,
    ]).toEqual([10, null, null]);
  });

  test("a corrected date keeps the last one", () => {
    const result = fields(
      "[T:confirm with Priya] by [U:thursday the 29th] [F:actually make that] [U:wednesday the 28th]"
    );
    expect(result.dueDate).toBe("2026-10-28");
  });

  test("a corrected time keeps the last one", () => {
    const result = fields(
      "[T:call back Ms Alvarez] [S:thursday at nine fifteen] no wait [S:nine forty five]"
    );
    expect(result.startDate).toBe("2026-10-29");
    expect(result.startTime).toBe("09:45:00");
  });

  test.each(["9:15am", "actually 9:15am"])(
    "an adjacent clock %p overrides the earlier clock",
    (clock) => {
      const result = fields(`[T:call] [S:Friday at 9am], [S:${clock}]`);
      expect(result.startDate).toBe("2026-10-23");
      expect(result.startTime).toBe("09:15:00");
    }
  );

  test("a quarter-hour repeat keeps only its anchored start", () => {
    const result = fields(
      "[R:every quarter of an hour] starting [S:tomorrow at noon]"
    );
    expect(result.startDate).toBe("2026-10-24");
    expect(result.startTime).toBe("12:00:00");
    expect(result.recurrence).toBeNull();
  });

  test("this workweek ends on the preceding Friday when read on Saturday", () => {
    const saturday = now.add({ days: 1 });
    expect(fields("[U:end of this workweek]", saturday).dueDate).toBe(
      "2026-10-23"
    );
  });

  test("a deadline with only a time is on the start's day", () => {
    const result = fields(
      "[T:ulpan hw] start [S:nov 5 at 1:15pm] / due [U:4pm] / [M:35 min]"
    );
    expect(result.startDate).toBe("2026-11-05");
    expect(result.dueDate).toBe("2026-11-05");
    expect(fields("[T:handoff] [S:tomorrow 9am] due [U:930am]").dueDate).toBe(
      "2026-10-24"
    );
  });

  test("a repeat with a start and an end", () => {
    const result = fields(
      "[T:check hives] [R:every other sun 9am] starting [S:oct 25] [R:thru dec 20]"
    );
    expect(result.startDate).toBe("2026-10-25");
    expect(result.startTime).toBe("09:00:00");
    expect(result.recurrence).toEqual({
      byDay: ["SU"],
      freq: "WEEKLY",
      interval: 2,
      until: "2026-12-20",
    });
  });

  test("the last weekday of the month has no repeat but a date", () => {
    const result = fields(
      "[T:renew pass] [R:last weekday of every month at 7:15 am]"
    );
    expect(result.startDate).toBe("2026-10-30");
    expect(result.startTime).toBe("07:15:00");
    expect(result.recurrence).toBeNull();
  });

  test("a start and a deadline", () => {
    const result = fields("[T:draft report] [S:monday], due [U:friday]");
    expect(result.startDate).toBe("2026-10-26");
    expect(result.dueDate).toBe("2026-10-23");
  });

  test("a repeat with a time sets the first start", () => {
    const result = fields("[T:standup] [R:every weekday at 9:30]");
    expect(result.recurrence).toEqual({
      byDay: ["MO", "TU", "WE", "TH", "FR"],
      freq: "WEEKLY",
      interval: 1,
    });
    expect(result.startDate).toBe("2026-10-26");
    expect(result.startTime).toBe("09:30:00");
  });

  test("a repeat anchored by its start", () => {
    const result = fields(
      "[T:water plants] [R:every monday] starting [S:next week]"
    );
    expect(result.recurrence).toEqual({
      byDay: ["MO"],
      freq: "WEEKLY",
      interval: 1,
    });
    expect(result.startDate).toBe("2026-10-26");
  });

  test("a repeat anchored by its deadline", () => {
    const result = fields("[T:pay rent] [R:every month] by [U:the 1st]");
    expect(result.recurrence).toEqual({
      byMonthDay: 1,
      freq: "MONTHLY",
      interval: 1,
    });
    expect(result.startDate).toBe("2026-11-01");
  });

  test.each([
    [
      "mon wed fri at 6am",
      { byDay: ["MO", "WE", "FR"], freq: "WEEKLY", interval: 1 },
    ],
    ["mwf", { byDay: ["MO", "WE", "FR"], freq: "WEEKLY", interval: 1 }],
    ["nightly", { freq: "DAILY", interval: 1 }],
    ["once a month", { byMonthDay: 23, freq: "MONTHLY", interval: 1 }],
    ["quarterly", { byMonthDay: 23, freq: "MONTHLY", interval: 3 }],
    [
      "m-f",
      { byDay: ["MO", "TU", "WE", "TH", "FR"], freq: "WEEKLY", interval: 1 },
    ],
  ])("understands the repeat %p", (phrase, recurrence) => {
    const result = fields(`[T:stretch] [R:${phrase}]`);
    expect(result.recurrence).toEqual(recurrence as never);
  });

  test("a repeat the schema can't hold keeps its first date", () => {
    const result = fields("[T:book club] [R:first monday of every month]");
    expect(result.recurrence).toBeNull();
    expect(result.startDate).toBe("2026-11-02");
  });

  test("a start listing weekdays repeats on them", () => {
    const result = fields("[T:gym] [S:mon wed fri at 6am]");
    expect(result.recurrence).toEqual({
      byDay: ["MO", "WE", "FR"],
      freq: "WEEKLY",
      interval: 1,
    });
    expect([result.startDate, result.startTime]).toEqual([
      "2026-10-26",
      "06:00:00",
    ]);
  });

  test("alternative weekdays don't repeat", () => {
    const result = fields("[T:dentist] [S:mon or tue]");
    expect([result.recurrence, result.startDate]).toEqual([null, "2026-10-26"]);
  });

  test("a weekly repeat with a deadline keeps its weekly rule", () => {
    expect(
      fields("[T:mow] [R:every other friday] before [U:nov 6]").recurrence
    ).toEqual({ byDay: ["FR"], freq: "WEEKLY", interval: 2 });
  });

  test("normalizes links", () => {
    const result = fields(
      "[T:review] [L:github.com/a/b/pull/1]. [L:https://x.dev/y]"
    );
    expect(result.links).toEqual([
      "https://github.com/a/b/pull/1",
      "https://x.dev/y",
    ]);
  });
});

describe("disputed deadlines and recurrence", () => {
  test("a clock cue outside the marked field disambiguates a dotted pair", () => {
    expect(fields("[T:call] at [S:9.03]").startTime).toBe("09:03:00");
  });

  test("a clock deadline follows the first actual occurrence", () => {
    const march = Temporal.ZonedDateTime.from(
      "2027-03-14T09:40:00-04:00[America/New_York]"
    );
    const result = fields(
      "[R:Every other Thursday] by [U:4pm] starting [S:Dec 3] [T:call client]",
      march
    );
    expect([result.startDate, result.dueDate, result.startTime]).toEqual([
      "2027-12-09",
      "2027-12-09",
      null,
    ]);
  });

  test("a deadline can advance a daily occurrence without supplying a start time", () => {
    const at = Temporal.ZonedDateTime.from(
      "2026-12-31T16:45:00-08:00[America/Los_Angeles]"
    );
    const result = fields("[R:Daily] by [U:2pm] [T:confirm carton dims]", at);
    expect([result.startDate, result.dueDate, result.startTime]).toEqual([
      "2027-01-01",
      "2027-01-01",
      null,
    ]);
  });

  test("an earlier deadline still uses the named start day", () => {
    const at = Temporal.ZonedDateTime.from(
      "2027-02-26T13:20:00+00:00[Europe/London]"
    );
    expect(
      fields(
        "[T:chase the signed letter] [S:Thursday morning] by [U:ten to eight]",
        at
      ).dueDate
    ).toBe("2027-03-04");
  });

  test("a split elapsed range keeps its shared date", () => {
    const at = Temporal.ZonedDateTime.from(
      "2027-07-04T01:30:00-04:00[America/New_York]"
    );
    const result = fields(
      "[T:Log idle oil pressure], [S:after] dash [S:ten to fifteen minutes]",
      at
    );
    expect([result.startDate, result.startTime]).toEqual(["2027-07-04", null]);
  });

  test.each([
    [
      "[R:every Sunday before lunch through January]",
      { byDay: ["SU"], freq: "WEEKLY", interval: 1, until: "2027-01-31" },
    ],
    [
      "[R:every Sunday after dinner until winter break]",
      { byDay: ["SU"], freq: "WEEKLY", interval: 1 },
    ],
    ["[R:every shift through Friday]", null],
    ["[R:un jeudi sur deux]", { byDay: ["TH"], freq: "WEEKLY", interval: 2 }],
    [
      "[R:de segunda a sexta]",
      { byDay: ["MO", "TU", "WE", "TH", "FR"], freq: "WEEKLY", interval: 1 },
    ],
    [
      "[R:平日だけ]",
      { byDay: ["MO", "TU", "WE", "TH", "FR"], freq: "WEEKLY", interval: 1 },
    ],
    ["[R:يوم 05 من كل شهر]", { byMonthDay: 5, freq: "MONTHLY", interval: 1 }],
    ["[R:كل ٣ شهور]", { byMonthDay: 23, freq: "MONTHLY", interval: 3 }],
    [
      "[R:daily till Dec18]",
      { freq: "DAILY", interval: 1, until: "2026-12-18" },
    ],
    [
      "[R:daily] comma [R:stop after three calls]",
      { count: 3, freq: "DAILY", interval: 1 },
    ],
    [
      "[R:शनिवार शाम 5 बजे] [T:मिलना], [R:लगातार तीन शनिवार]",
      { byDay: ["SA"], count: 3, freq: "WEEKLY", interval: 1 },
    ],
    [
      "[R:po chetvergam cherez nedelyu] s [S:3 dekabrya] [R:po 25 fevralya, posle 18:00]",
      { byDay: ["TH"], freq: "WEEKLY", interval: 2, until: "2027-02-25" },
    ],
  ] satisfies [string, TaskRecurrence | null][])(
    "resolves %s",
    (marked, recurrence) => {
      expect(fields(marked).recurrence).toEqual(recurrence);
    }
  );
});

describe("clock context across field boundaries", () => {
  test("cues identify approximate clocks, deadlines and zero-padded ranges", () => {
    expect(fields("[T:call] around [S:7.03]").startTime).toBe("19:03:00");
    expect(fields("[T:send] before [U:9.05]").dueDate).toBe("2026-10-24");
    const range = fields("[T:cover the desk] from [S:08-10]");
    expect([range.startTime, range.durationMinutes]).toEqual(["08:00:00", 120]);
  });

  test("localized cues connect a marked dotted date and hour", () => {
    const result = fields("[T:riunione] il [S:21.12] alle [S:19]");
    expect([result.startDate, result.startTime]).toEqual([
      "2026-12-21",
      "19:00:00",
    ]);
  });

  test.each([
    "[T:backup] [R:every day at 10pm] by [U:2am]",
    "[T:backup] [R:every day] [S:at 10pm] by [U:2am]",
  ])("a repeating start can have an overnight deadline in %s", (marked) => {
    const result = fields(marked);
    expect([result.startDate, result.dueDate, result.startTime]).toEqual([
      "2026-10-23",
      "2026-10-24",
      "22:00:00",
    ]);
  });
});

describe("English words in the shipped parser", () => {
  const parse = createTaskParser(shippedWeights());
  test.each([
    ["Meet Dom at 9.15", "Meet Dom", "2026-10-24", "09:15:00", null],
    ["Email Kal the receipt", "Email Kal the receipt", null, null, null],
    ["do laundry at 5", "Do laundry", "2026-10-23", "17:00:00", null],
    // "for 7" names the alarm's setting, not when to do the task (SPEC.md).
    ["set alarm for 7", "Set alarm for 7", null, null, null],
  ] as const)("%s", (input, title, date, time, due) => {
    const result = parse(input, { now });
    expect([
      result.title,
      result.startDate?.toString() ?? null,
      result.startTime?.toString() ?? null,
      result.dueDate?.toString() ?? null,
    ]).toEqual([title, date, time, due]);
  });
});

test.each([
  ["[R:كل جمعة]", { byDay: ["FR"], freq: "WEEKLY", interval: 1 }],
  [
    "[R:по четвергам через неделю]",
    { byDay: ["TH"], freq: "WEEKLY", interval: 2 },
  ],
  [
    "[R:po sredam cherez nedelyu]",
    { byDay: ["WE"], freq: "WEEKLY", interval: 2 },
  ],
] satisfies [string, TaskRecurrence][])(
  "localized recurrence %s",
  (marked, recurrence) => {
    expect(fields(marked).recurrence).toEqual(recurrence);
  }
);

test.each([
  ["[T:send] [S:in] [M:2.5h]", "2026-10-23", "12:30:00"],
  ["[T:check] [S:in one] [M:and a half to two hours]", "2026-10-23", null],
  ["[T:call] [M:3.5 hrs] [S:from now]", "2026-10-23", "13:30:00"],
  ["[T:Revisar la factura] en [S:2] [R:semanas]", "2026-11-06", null],
  ["[T:Conferir o forno daqui a] [M:15 minutos]", "2026-10-23", "10:15:00"],
  ["[T:فحص الفرن بعد] [M:٢٠] [M:دقيقة]", "2026-10-23", "10:20:00"],
] as const)(
  "an explicit elapsed offset survives its span boundaries in %s",
  (marked, date, time) => {
    const result = fields(marked);
    expect([
      result.startDate,
      result.startTime,
      result.durationMinutes,
      result.recurrence,
    ]).toEqual([date, time, null, null]);
  }
);

test("a named Russian date cannot take a day number from the title", () => {
  const result = fields("[T:Позвонить Анне 10] [S:января в 14:00]");
  expect(result.title).toBe("Позвонить Анне 10");
  expect(result.startDate).not.toBe("2027-01-10");
});

test("a weekly start cannot take a recurrence interval from the title", () => {
  const result = fields("[T:Проверить счёт] по [S:четвергам] [T:через неделю]");
  expect(result.title).toBe("Проверить счёт через неделю");
  expect(result.recurrence).toBeNull();
});

test("an explicit repeat in a start span can stand on its own", () => {
  const result = fields("[T:شراء الخبز] [S:كل جمعة]");
  expect(result.recurrence).toEqual({
    byDay: ["FR"],
    freq: "WEEKLY",
    interval: 1,
  });
});

test.each(["[U:kal] tak", "[S:kal] [T:tak]"])(
  "reads the Hinglish deadline in %s",
  (deadline) => {
    const result = fields(`${deadline} [T:form bhejna]`);
    expect([result.dueDate, result.startDate]).toEqual(["2026-10-24", null]);
  }
);

test("a range marker joins dotted clock pieces", () => {
  const result = fields("[T:cover the desk] from [S:9.05] to [S:9.10]");
  expect([result.startTime, result.durationMinutes]).toEqual(["09:05:00", 5]);
});

test("an offset-like book title stays in the title", () => {
  const result = fields("[T:Get a copy of Around the World in Eighty Days]");
  expect([result.title, result.startDate]).toEqual([
    "Get a copy of Around the World in Eighty Days",
    null,
  ]);
});

test.each([
  "Read pages from 10-12",
  "Cover the desk from 08-10",
  "Scan the lot 64 tag",
  "Measure the ears on the 2 DIN",
  "Читать 2 часа",
  "पढ़ाई करना २ घंटे",
  "شراء الخبز كل جمعة",
  "Vérifier la facture dans 2 semaines",
  "Controllare la fattura tra 2 mesi",
])("title and description text stays literal in %s", (phrase) => {
  for (const marked of [`[T:${phrase}]`, `[T:Review] [D:${phrase}]`]) {
    expect(fields(marked)).toMatchObject({
      description: marked.includes("[D:") ? phrase : null,
      dueDate: null,
      durationMinutes: null,
      recurrence: null,
      startDate: null,
      startTime: null,
      title: marked.includes("[D:") ? "Review" : phrase,
    });
  }
});

test("an elapsed repair leaves an amount in a description untouched", () => {
  const result = fields("[T:Check the oven] [S:in] [D:two hours]");
  expect([
    result.description,
    result.startDate,
    result.durationMinutes,
  ]).toEqual(["Two hours", null, null]);
});

test.each([
  ["[T:check oat milk aisle] [S:7]", "Check oat milk aisle 7", null],
  ["[T:meet at gate] [S:5 tmrw]", "Meet at gate 5", "2026-10-24"],
  ["[T:clean room] [U:12]", "Clean room 12", null],
])(
  "a number after a place word stays in the title: %s",
  (marked, title, date) => {
    const result = fields(marked);
    expect([
      result.title,
      result.startDate ?? result.dueDate,
      result.startTime,
    ]).toEqual([title, date, null]);
  }
);

test("a clock after an ordinary title word is still a time", () => {
  expect(fields("[T:call mom] [S:5]").startTime).toBe("17:00:00");
});
