import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { resolveFields, titleWithout } from "./fields";
import { createTaskParser } from "./parser";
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

  test("joins adjacent schedule spans across a clock cue", () => {
    expect(fields("[T:meet] [S:Saturday Nov 7] at [S:8pm]")).toMatchObject({
      startDate: "2026-11-07",
      startTime: "20:00:00",
    });
  });

  test("resolves a deadline with a split prefix", () => {
    expect(fields("[T:finish timesheet] due [U:on] [U:the 1st]").dueDate).toBe(
      "2026-11-01"
    );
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

  test("a later clock replaces the clock in an adjacent date span", () => {
    expect(fields("[T:call] [S:Friday at 9am], [S:9:15am]")).toMatchObject({
      startDate: "2026-10-23",
      startTime: "09:15:00",
    });
  });

  test("a split clock inherits a meridiem from a written day part", () => {
    expect(fields("[T:call] [S:tomorrow morning] then [S:7]").startTime).toBe(
      "07:00:00"
    );
    expect(fields("[T:call] [S:tomorrow morn] then [S:7]").startTime).toBe(
      "19:00:00"
    );
  });

  test("a clock deadline shares its start date", () => {
    expect(fields("[S:Nov 5 at 1:15pm] / due [U:4pm]")).toMatchObject({
      dueDate: "2026-11-05",
      startDate: "2026-11-05",
    });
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

  test("a repeat anchored by its deadline", () => {
    const result = fields("[T:pay rent] [R:every month] by [U:the 1st]");
    expect(result.recurrence).toEqual({
      byMonthDay: 1,
      freq: "MONTHLY",
      interval: 1,
    });
    expect(result.startDate).toBe("2026-11-01");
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

  test("a count in a separate repeat span applies to the recurrence", () => {
    expect(
      fields("[R:daily] comma [R:stop after three calls]").recurrence
    ).toEqual({
      count: 3,
      freq: "DAILY",
      interval: 1,
    });
  });

  test("a deadline after through sets the repeat's end date", () => {
    expect(fields("[R:every Sunday] through [U:January]").recurrence).toEqual({
      byDay: ["SU"],
      freq: "WEEKLY",
      interval: 1,
      until: "2027-01-31",
    });
  });
});

describe("clock context across field boundaries", () => {
  test("cues identify approximate clocks, deadlines and zero-padded ranges", () => {
    expect(fields("[T:call] around [S:7.03]").startTime).toBe("19:03:00");
    expect(fields("[T:send] before [U:9.05]").dueDate).toBe("2026-10-24");
    const range = fields("[T:cover the desk] from [S:08-10]");
    expect([range.startTime, range.durationMinutes]).toEqual(["08:00:00", 120]);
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
  const TAGS = [
    "Errands",
    "Health",
    "Home",
    "Reading",
    "Side project",
    "Work",
  ].map((name) => ({ id: name, name }));
  test("keeps an initialism labelled as filler between title spans", () => {
    expect(parse("Call UM registrar tomorrow", { now }).title).toBe(
      "Call UM registrar"
    );
  });

  test("anchors a clock qualified by early tonight to the same day", () => {
    const evening = Temporal.ZonedDateTime.from(
      "2026-12-04T19:41:00-05:00[America/New_York]"
    );
    const result = parse("Call Mom 6pm early tonight", { now: evening });
    expect(result.startDate?.toString()).toBe("2026-12-04");
  });

  test.each([
    ["Meet Dom at 9.15", "Meet Dom", "2026-10-24", "09:15:00", null],
    // "for 7" names the alarm's setting, not when to do the task (SPEC.md).
    ["set alarm for 7", "Set alarm for 7", null, null, null],
    ["Buy stamps 3", "Buy stamps 3", null, null, null],
    ["Buy stamps 1", "Buy stamps 1", null, null, null],
    ["email bob 2", "Email bob 2", null, null, null],
    ["Chapter 3", "Chapter 3", null, null, null],
    ["iPhone 17", "IPhone 17", null, null, null],
    ["Buy 2 lightbulbs", "Buy 2 lightbulbs", null, null, null],
    ["Q3 review", "Q3 review", null, null, null],
    ["Review chapter 4", "Review chapter 4", null, null, null],
    ["call mom at 4", "Call mom", "2026-10-23", "16:00:00", null],
    ["gym 6-7pm", "Gym", "2026-10-23", "18:00:00", null],
    ["Buy stamps 3pm", "Buy stamps", "2026-10-23", "15:00:00", null],
    ["Buy stamps 3 pm", "Buy stamps", "2026-10-23", "15:00:00", null],
    ["Buy stamps 3:00", "Buy stamps", "2026-10-23", "15:00:00", null],
    ["Buy stamps 15:00", "Buy stamps", "2026-10-23", "15:00:00", null],
    ["Buy stamps noon", "Buy stamps", "2026-10-23", "12:00:00", null],
    [
      "Lunch with Ana Friday 1pm 45m",
      "Lunch with Ana",
      "2026-10-23",
      "13:00:00",
      null,
    ],
  ] as const)("%s", (input, title, date, time, due) => {
    // With tags to choose from, as the apps call it: the model then reads
    // a lone last number as a clock more often.
    const result = parse(input, { now, tags: TAGS });
    expect([
      result.title,
      result.startDate?.toString() ?? null,
      result.startTime?.toString() ?? null,
      result.dueDate?.toString() ?? null,
    ]).toEqual([title, date, time, due]);
  });
});

test.each([
  ["[T:send] [S:in] [M:2.5h]", "2026-10-23", "12:30:00"],
  ["[T:check] [S:in one] [M:and a half to two hours]", "2026-10-23", null],
  ["[T:call] [M:3.5 hrs] [S:from now]", "2026-10-23", "13:30:00"],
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

test("a range marker joins dotted clock pieces", () => {
  const result = fields("[T:cover the desk] from [S:9.05] to [S:9.10]");
  expect([result.startTime, result.durationMinutes]).toEqual(["09:05:00", 5]);
});

test("schedule-like title and description text stays literal", () => {
  expect(
    fields(
      "[T:Get a copy of Around the World in Eighty Days] [D:Cover the desk from 08-10]"
    )
  ).toMatchObject({
    description: "Cover the desk from 08-10",
    durationMinutes: null,
    startDate: null,
    startTime: null,
    title: "Get a copy of Around the World in Eighty Days",
  });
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

test.each([
  ["[T:Buy stamps] [S:3]", "Buy stamps 3"],
  ["[T:Buy stamps] [S:1]", "Buy stamps 1"],
  ["[T:email bob] [U:2]", "Email bob 2"],
  ["[T:Buy stamps] [M:30]", "Buy stamps 30"],
  ["[T:Buy stamps] [S:3] [G:#errands]", "Buy stamps 3"],
  ["[S:3]", "3"],
])("a number alone after the title stays in it: %s", (marked, title) => {
  const result = fields(marked);
  expect([
    result.title,
    result.startDate,
    result.startTime,
    result.dueDate,
    result.durationMinutes,
  ]).toEqual([title, null, null, null, null]);
});

test.each([
  ["[T:call mom] at [S:4]", "Call mom", "16:00:00", null],
  ["[T:call mom] @[S:4]", "Call mom", "16:00:00", null],
  ["[T:dinner] [S:tmrw] [S:7]", "Dinner", "19:00:00", null],
  ["[T:standup] [S:9] [M:15m]", "Standup", "09:00:00", 15],
  ["[T:stretch] for [M:20]", "Stretch", null, 20],
  ["[T:run the backup] [S:1530]", "Run the backup", "15:30:00", null],
])(
  "a number with a cue or beside a time is read: %s",
  (marked, title, time, minutes) => {
    const result = fields(marked);
    expect([result.title, result.startTime, result.durationMinutes]).toEqual([
      title,
      time,
      minutes,
    ]);
  }
);

test("a number after the title follows a deadline's cue", () => {
  const result = fields("[T:send report] by [U:5]");
  expect([result.title, result.dueDate]).toEqual(["Send report", "2026-10-23"]);
});

describe("titleWithout", () => {
  function title(marked: string) {
    const { spans, text } = parseMarkup(marked);
    return titleWithout(spans, ["S", "M"], text);
  }

  test("drops the fields named, their linking words and the filler", () => {
    expect(
      title(
        "[F:remind me to] [T:have lunch with Ana] on [S:friday at 1pm] for [M:45m]"
      )
    ).toBe("Have lunch with Ana");
  });

  test("keeps everything else that was read, in the order typed", () => {
    expect(
      title(
        "[T:dentist] [S:tomorrow 3-4pm] [D:high priority], [G:#health] by [U:friday]"
      )
    ).toBe("Dentist high priority, #health friday");
    expect(title("[T:standup] [R:every monday] [M:15m]")).toBe(
      "Standup every monday"
    );
  });

  test("is empty when only the fields named were read", () => {
    expect(title("[S:lunch]")).toBe("");
  });
});
