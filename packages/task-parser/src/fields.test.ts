import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { resolveFields, splitRepeatTime } from "./fields";
import { createTaskParser } from "./parser";
import { parseMarkup, toMarkup } from "./spans";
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

test("keeps the event a deadline refers to", () => {
  expect(
    fields(
      "[T:finish charcoal study of the old church doorway] before [U:monday's critique]"
    )
  ).toMatchObject({
    dueDate: "2026-10-26",
    title: "finish charcoal study of the old church doorway before critique",
  });
  expect(
    fields(
      "[T:Pick up cold-pressed watercolor paper] before [U:Tuesday]'s [T:class]"
    ).title
  ).toBe("Pick up cold-pressed watercolor paper before class");
});

test("keeps consecutive note labels with their values", () => {
  expect(
    fields(
      "[T:Grant packet ready] [R:every Friday]. Owner: [D:Imani]. Approval: [D:Rosa]."
    ).description
  ).toBe("Owner: Imani. Approval: Rosa");
});

test.each([
  [
    "[F:remind me to] [T:call mom about the trip] [S:tmrw at 4] for [M:30 min], [D:ask her to bring passports] [G:#family]",
    {
      description: "ask her to bring passports",
      dueDate: null,
      durationMinutes: 30,
      links: [],
      recurrence: null,
      startDate: "2026-10-24",
      startTime: "16:00:00",
      title: "call mom about the trip",
    },
  ],
  [
    "[T:call] [S:tomorrow] [T:the landlord]",
    { title: "call the landlord", startDate: "2026-10-24" },
  ],
  [
    "[T:fix the totals] — [D:formula skips row 28]; [D:check tab 3], [D:ask Sam] and [D:send it]",
    { description: "formula skips row 28; check tab 3, ask Sam and send it" },
  ],
  [
    "[F:remind me] [T:to ask Maya for the folder]",
    { title: "ask Maya for the folder" },
  ],
  ["[T:to do list]", { title: "to do list" }],
  ["[T:stretch for] [M:10 minutes]", { title: "stretch" }],
  ["[T:check in] [S:tomorrow]", { title: "check in" }],
  [
    "[T:call the church office] [S:monday morning] to [D:confirm I can cover the desk] [S:november 4]",
    { startDate: "2026-10-26" },
  ],
  [
    "[T:order calf feed] [S:tomorrow] after the round, about [S:half nine]",
    { startTime: "09:30:00" },
  ],
  [
    "[T:meet] [S:Saturday Nov 7] at [S:8pm]",
    { startDate: "2026-11-07", startTime: "20:00:00" },
  ],
  ["[T:finish timesheet] due [U:on] [U:the 1st]", { dueDate: "2026-11-01" }],
  [
    "[T:practice chords] for [M:ten to fifteen minutes]",
    { durationMinutes: 10, startDate: null, startTime: null },
  ],
  [
    "[T:confirm with Priya] by [U:thursday the 29th] [F:actually make that] [U:wednesday the 28th]",
    { dueDate: "2026-10-28" },
  ],
  [
    "[T:call] [S:Friday at 9am], [S:9:15am]",
    { startDate: "2026-10-23", startTime: "09:15:00" },
  ],
  ["[T:call] [S:tomorrow morning] then [S:7]", { startTime: "07:00:00" }],
  ["[T:call] [S:tomorrow morn] then [S:7]", { startTime: "19:00:00" }],
  [
    "[S:Nov 5 at 1:15pm] / due [U:4pm]",
    { dueDate: "2026-11-05", startDate: "2026-11-05" },
  ],
  [
    "[T:check hives] [R:every other sun 9am] starting [S:oct 25] [R:thru dec 20]",
    {
      startDate: "2026-10-25",
      startTime: "09:00:00",
      recurrence: {
        byDay: ["SU"],
        freq: "WEEKLY",
        interval: 2,
        until: "2026-12-20",
      },
    },
  ],
  [
    "[T:pay rent] [R:every month] by [U:the 1st]",
    {
      startDate: "2026-11-01",
      recurrence: { byMonthDay: 1, freq: "MONTHLY", interval: 1 },
    },
  ],
  [
    "[T:book club] [R:first monday of every month]",
    { recurrence: null, startDate: "2026-11-02" },
  ],
  [
    "[T:gym] [S:mon wed fri at 6am]",
    {
      recurrence: { byDay: ["MO", "WE", "FR"], freq: "WEEKLY", interval: 1 },
      startDate: "2026-10-26",
      startTime: "06:00:00",
    },
  ],
  ["[T:dentist] [S:mon or tue]", { recurrence: null, startDate: "2026-10-26" }],
  [
    "[T:review] [L:github.com/a/b/pull/1]. [L:https://x.dev/y]",
    { links: ["https://github.com/a/b/pull/1", "https://x.dev/y"] },
  ],
  [
    "[T:cover the desk] from [S:9.05] to [S:9.10]",
    { startTime: "09:05:00", durationMinutes: 5 },
  ],
  [
    "[T:Get a copy of Around the World in Eighty Days] [D:Cover the desk from 08-10]",
    {
      description: "Cover the desk from 08-10",
      durationMinutes: null,
      startDate: null,
      startTime: null,
      title: "Get a copy of Around the World in Eighty Days",
    },
  ],
  [
    "[T:Check the oven] [S:in] [D:two hours]",
    { description: "two hours", startDate: null, durationMinutes: null },
  ],
  [
    "[T:meet at gate] [S:5 tmrw]",
    { title: "meet at gate 5", startDate: "2026-10-24", startTime: null },
  ],
  [
    "[T:clean room] [U:12]",
    { title: "clean room 12", startDate: null, dueDate: null, startTime: null },
  ],
] satisfies [string, Partial<ReturnType<typeof fields>>][])(
  "%s",
  (marked, expected) => {
    const checked = Object.entries(fields(marked)).filter(([field]) =>
      Object.hasOwn(expected, field)
    );
    expect(Object.fromEntries(checked)).toEqual(expected);
  }
);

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

describe("whole days and ranges", () => {
  test.each([
    ["[T:offsite] [S:tomorrow all day]", "2026-10-24"],
    ["[T:offsite] [S:all-day monday]", "2026-10-26"],
  ])("%s takes the whole day without repeating", (marked, date) => {
    const { allDay, recurrence, startDate, startTime } = fields(marked);
    expect([allDay, startDate, startTime, recurrence]).toEqual([
      true,
      date,
      null,
      null,
    ]);
  });

  test.each([
    ["[T:weekend trip] [S:dec 19-21]", "2026-12-19", "2026-12-21"],
    [
      "[T:maintenance] [S:between Friday and Sunday]",
      "2026-10-23",
      "2026-10-25",
    ],
    ["[T:out] from [S:Friday to next Wednesday]", "2026-10-23", "2026-10-28"],
    ["[T:offsite] [S:19 to 21 December]", "2026-12-19", "2026-12-21"],
    ["[T:ski lessons] [S:Jan 16 and 17]", "2027-01-16", "2027-01-17"],
    ["[T:visit] [S:dec 19 through 21]", "2026-12-19", "2026-12-21"],
    ["[F:OOO] [S:dec 22 - jan 2]", "2026-12-22", "2027-01-02"],
    ["[T:conference] [S:march 3 to march 6]", "2027-03-03", "2027-03-06"],
    ["[T:trip] [S:jun 3 to 5]", "2027-06-03", "2027-06-05"],
    ["[T:vacation] [S:next monday to friday]", "2026-10-26", "2026-10-30"],
    ["[T:vacation] from [S:monday until friday]", "2026-10-26", "2026-10-30"],
  ])("%s runs from its first day to its last", (marked, start, last) => {
    const { allDay, dueDate, startDate, startTime } = fields(marked);
    expect([allDay, startDate, startTime, dueDate]).toEqual([
      true,
      start,
      null,
      last,
    ]);
  });

  test("an hour after a cue the model left out is still a time", () => {
    const result = fields("[T:call mom] at [S:3 on dec 19]");
    expect([result.startDate, result.startTime]).toEqual([
      "2026-12-19",
      "15:00:00",
    ]);
  });

  test("a range with a clock before each day runs from one to the other", () => {
    const result = fields("[T:conference] [S:9am monday to 5pm wednesday]");
    expect([
      result.startDate,
      result.startTime,
      result.durationMinutes,
    ]).toEqual(["2026-10-26", "09:00:00", 3360]);
  });

  test("a day before its month leaves room for the end clock", () => {
    const result = fields(
      "[T:Jules visiting] [S:19 December 9 am to 21 December 5 pm]"
    );
    expect(result.durationMinutes).toBe(3360);
  });

  test("a clock range split before the named day keeps both clocks", () => {
    const result = fields("[T:swim] [S:7:15 am] — [S:8:30 am tmr]");
    expect([
      result.startDate,
      result.startTime,
      result.durationMinutes,
    ]).toEqual(["2026-10-24", "07:15:00", 75]);
  });

  test("a weekly repeat starts on the specified weekday", () => {
    const result = fields(
      "[T:call] [R:every weekday at 9] starting [S:tuesday]"
    );
    expect([result.startDate, result.recurrence?.freq]).toEqual([
      "2026-10-27",
      "WEEKLY",
    ]);
  });

  test.each([
    ["[T:gym] [R:mon and wed] [S:next week]", "2026-10-26", "2026-11-01"],
    ["[T:gym] [S:next week monday and wednesday]", "2026-10-26", "2026-11-01"],
    ["[T:gym] [R:mon and wed] starting [S:next week]", "2026-10-26", undefined],
    ["[T:gym] [R:weekly] [S:next week]", "2026-10-26", undefined],
    [
      "[T:gym] [R:every other mon and wed] [S:next week]",
      "2026-10-26",
      undefined,
    ],
    [
      "[T:gym] [R:mon and wed] effective [S:next week]",
      "2026-10-26",
      undefined,
    ],
    ["[T:gym] [R:mon and wed] [S:next week] onwards", "2026-10-26", undefined],
    [
      "[T:work] [R:every day 9 until 5] [S:next week]",
      "2026-10-26",
      "2026-11-01",
    ],
    [
      "[T:gym] [R:every day] [S:next week] [R:until nov 4]",
      "2026-10-26",
      "2026-11-04",
    ],
    ["[T:report] [R:every day] by [U:next week]", "2026-10-23", "2026-11-01"],
  ])("%s respects the repeat's start and end dates", (marked, start, until) => {
    const { recurrence, startDate } = fields(marked);
    if (until === undefined) {
      expect(recurrence?.freq).toBe("WEEKLY");
    }
    expect([startDate, recurrence?.until]).toEqual([start, until]);
  });

  test("a repeat keeps the length of its time range", () => {
    const result = fields("[T:team standup] [R:every weekday 9:30-9:45]");
    expect([result.startTime, result.durationMinutes]).toEqual([
      "09:30:00",
      15,
    ]);
  });

  test.each([
    ["[T:karaoke] [R:10:30pm til 1am fri]", "22:30:00", 150],
    ["[T:hackathon] [R:fri 6pm through sun 6pm]", "18:00:00", 2880],
    ["[T:hackathon] [S:fri 6pm - sun 6pm]", "18:00:00", 2880],
    ["[T:hackathon] [S:fri 6pm] - [U:sun 6pm]", "18:00:00", 2880],
    ["[T:party] [S:fri 9pm-12]", "21:00:00", 180],
    ["[T:party] [R:friday till 2pm]", "14:00:00", null],
    ["[T:march sale] starting [R:friday till 2pm]", "14:00:00", null],
    ["[T:repeat blood test] [S:friday 2pm] [R:till 3:30pm]", "14:00:00", 90],
    ["[S:fri 2pm] [R:till 4pm] [T:start packing for monday]", "14:00:00", 120],
    ["[T:kickoff] [S:friday] starting [S:9am]", "09:00:00", null],
    ["[S:friday 3pm] [T:start january report]", "15:00:00", null],
    ["[T:pay rent] [S:friday 3pm], [D:lease] from [S:jan 1]", "15:00:00", null],
    ["[T:gym] [S:friday 2pm] starting [S:monday]", "14:00:00", null],
    ["[T:sales report] [S:friday as of oct 31]", null, null],
    ["[T:paint] [S:friday] [T:for the class] starting [S:nov 2]", null, null],
    ["[T:rent car] [S:friday from jan 8 to jan 10]", null, null],
  ])("%s happens once", (marked, time, minutes) => {
    const result = fields(marked);
    expect([
      result.startDate,
      result.startTime,
      result.durationMinutes,
      result.recurrence,
    ]).toEqual(["2026-10-23", time, minutes, null]);
  });

  test.each([
    "[T:our weekly sync] [R:friday till 2pm]",
    "[T:gym repeats] [R:friday till 2pm]",
    "[T:gym] [R:friday till 2pm all summer]",
    "[T:gym] [R:friday mornings from 7 till 8]",
    "[T:gym] [R:fri 7am through dec 18]",
    "[T:gym] [S:fri 7-8am] [R:for 6 weeks]",
    "[T:write] [S:1 to 3] [R:mon - fri]",
  ])("%s repeats", (marked) => {
    expect(fields(marked).recurrence?.freq).toBe("WEEKLY");
  });

  test.each([
    ["[T:gym] [R:friday 2pm] starting [S:jan 8]", "2027-01-08", "WEEKLY"],
    ["[T:choir] [S:tuesday 4pm], starting [S:jan 4]", "2027-01-05", "WEEKLY"],
    ["[T:choir] [S:sat 9am from saturday jan 9]", "2027-01-09", "WEEKLY"],
    ["[S:tuesday 4pm] [T:choir starts] in [U:jan]", "2027-01-05", "WEEKLY"],
    ["starting [S:jan 4] [T:choir] [S:tuesday]", "2027-01-05", "WEEKLY"],
    ["[T:new job] starting [S:jan 12], [S:tuesday 9am]", "2027-01-12", null],
  ])("%s starts on %s", (marked, start, freq) => {
    const { dueDate, recurrence, startDate } = fields(marked);
    expect([startDate, recurrence?.freq ?? null, dueDate]).toEqual([
      start,
      freq,
      null,
    ]);
  });

  test.each([
    ["[R:Weekly] [T:review]", "Weekly review", "WEEKLY"],
    ["[T:Team] [R:daily standup] [R:9am]", "Team daily standup", "DAILY"],
    ["[R:mon wed fri - daily] [T:standup]", "daily standup", "WEEKLY"],
    ["[R:8am and 8pm daily] [T:meds]", "daily meds", "DAILY"],
    ["[R:NYT daily] [T:crossword]", "NYT daily crossword", "DAILY"],
    ["[R:Monthly]: [T:pay rent]", "pay rent", "MONTHLY"],
  ])("%s is called %s, and repeats", (marked, title, freq) => {
    const result = fields(marked);
    expect([result.title, result.recurrence?.freq]).toEqual([title, freq]);
  });

  test.each([
    ["[R:Weekly 1:1] [T:with Ana] [R:fridays 2pm]", "Weekly 1:1 with Ana", 14],
    ["[R:Monthly one on one friday 10am]", "Monthly one on one", 10],
    ["[T:slides] before [S:1-1 friday 10am]", "slides before 1-1", 10],
    ["[T:team 1 on] [S:1 friday 10am]", "team 1 on 1", 10],
    ["[F:one on one] [T:with Ana] [S:tomorrow 3pm]", "one on one with Ana", 15],
    ["[R:weekly 1:1s at 2pm]", "weekly 1:1s", 14],
    ["[T:dentist] [S:1-1-27 9am]", "dentist", 9],
    ["[T:dentist] [S:2027-1-1 9am]", "dentist", 9],
    // On its way to "friday 1:15".
    ["[T:lunch] [S:friday 1:1]", "lunch", 13],
  ])("%s is called %s, at %d", (marked, title, hour) => {
    const result = fields(marked);
    expect([result.title, Number(result.startTime?.slice(0, 2))]).toEqual([
      title,
      hour,
    ]);
  });

  test("a repeat's hour ends that day, its date the repeat", () => {
    const { durationMinutes, recurrence } = fields(
      "[T:gym] [R:every friday 1pm till 2 until 2 jan]"
    );
    expect([durationMinutes, recurrence?.until]).toEqual([60, "2027-01-02"]);
    const weeks = fields("[T:gym] [R:every friday 1pm till 3 weeks from now]");
    expect([weeks.durationMinutes, weeks.recurrence?.until]).toEqual([
      null,
      "2026-11-13",
    ]);
    // Only after an hour: nights start at 8 here, not at 11.
    expect(fields("[T:gym] [R:saturday nights till 11]").startTime).toBe(
      "20:00:00"
    );
  });

  test("a start and a deadline on two days stay a start and a deadline", () => {
    const result = fields("[T:finish report] [S:friday at 4pm] - [U:monday]");
    expect([
      result.startDate,
      result.startTime,
      result.dueDate,
      result.recurrence,
    ]).toEqual(["2026-10-23", "16:00:00", "2026-10-26", null]);
  });
});

test.each([
  [
    "[S:Lunch tomorrow] [T:with Ann]",
    "Lunch with Ann",
    "2026-10-24",
    "12:00:00",
    null,
  ],
  ["[R:every friday lunch]", "lunch", "2026-10-23", "12:00:00", null],
  ["[S:in 2 days lunch]", "lunch", "2026-10-25", "12:00:00", null],
  ["[S:Lunch tomorrow 1pm]", "Lunch", "2026-10-24", "13:00:00", null],
  ["[S:Lunch tomorrow until 2pm]", "Lunch", "2026-10-24", "12:00:00", 120],
  ["[S:tomorrow lunch 1]", "lunch", "2026-10-24", "13:00:00", null],
  ["[S:Tuesday lunch nov 3]", "lunch", "2026-11-03", "12:00:00", null],
  ["[S:Next week lunch friday at 1]", "lunch", "2026-10-30", "13:00:00", null],
  ["[S:First lunch tomorrow]", "First lunch", "2026-10-24", "12:00:00", null],
  [
    "[S:tomorrow lunch] & [T:learn]",
    "lunch & learn",
    "2026-10-24",
    "12:00:00",
    null,
  ],
  ["[T:Team] [S:lunch tomorrow]", "Team lunch", "2026-10-24", "12:00:00", null],
  // The model can mark the rest as a start of its own.
  [
    "[T:Kickoff] [S:lunch] at [S:1:30 tomorrow]",
    "Kickoff lunch",
    "2026-10-24",
    "13:30:00",
    null,
  ],
  [
    "[T:Kickoff] [S:lunch] [S:tomorrow until 2]",
    "Kickoff lunch",
    "2026-10-24",
    "12:00:00",
    120,
  ],
  [
    "[T:Kickoff] [S:lunch] till [S:2]",
    "Kickoff lunch",
    "2026-10-23",
    "12:00:00",
    120,
  ],
  [
    "[S:Business lunch] from [S:12:30 tomorrow]",
    "Business lunch",
    "2026-10-24",
    "12:30:00",
    null,
  ],
  // Only its end.
  [
    "[T:Team lunch] [S:tomorrow until 2]",
    "Team lunch",
    "2026-10-24",
    "12:00:00",
    120,
  ],
  [
    "[T:Team lunch] until [U:1:30 tomorrow]",
    "Team lunch",
    "2026-10-24",
    "12:00:00",
    90,
  ],
  ["[S:Lunch until 2]", "Lunch", "2026-10-23", "12:00:00", 120],
  [
    "[T:Team lunch] [R:every saturday until 2]",
    "Team lunch",
    "2026-10-24",
    "12:00:00",
    120,
  ],
  [
    "[T:Team lunch] at [S:1 tomorrow] until [U:2]",
    "Team lunch",
    "2026-10-24",
    "13:00:00",
    60,
  ],
  // Not its end.
  [
    "[T:Postpone lunch] until [S:2]",
    "Postpone lunch",
    "2026-10-23",
    "14:00:00",
    null,
  ],
  [
    "[T:Lunch with Ann] until [S:monday at 1]",
    "Lunch with Ann",
    "2026-10-26",
    "13:00:00",
    null,
  ],
  [
    "[T:Team lunch] [R:saturdays until dec 5 from 1 to 3]",
    "Team lunch",
    "2026-10-24",
    "13:00:00",
    120,
  ],
  // Only a time.
  [
    "[S:tomorrow at lunch] [T:call Bob]",
    "call Bob",
    "2026-10-24",
    "12:00:00",
    null,
  ],
  [
    "[S:tomorrow around lunch] [T:call Bob]",
    "call Bob",
    "2026-10-24",
    "12:00:00",
    null,
  ],
  [
    "[T:Take pills] [R:every day with dinner]",
    "Take pills with dinner",
    "2026-10-23",
    null,
    null,
  ],
  [
    "[T:Call Bob] [S:tomorrow lunch]",
    "Call Bob",
    "2026-10-24",
    "12:00:00",
    null,
  ],
  [
    "[T:Call Bob] [S:lunch break tomorrow]",
    "Call Bob",
    "2026-10-24",
    "12:00:00",
    null,
  ],
  [
    "[T:Call Bob] [S:lunch-time tomorrow]",
    "Call Bob",
    "2026-10-24",
    "12:00:00",
    null,
  ],
])(
  "a meal in a start is the title: %s",
  (marked, title, startDate, startTime, durationMinutes) => {
    expect(fields(marked)).toMatchObject({
      durationMinutes,
      startDate,
      startTime,
      title,
    });
  }
);

describe("clock context across field boundaries", () => {
  test("cues identify approximate clocks, deadlines and zero-padded ranges", () => {
    // Without the cue, the second clock makes the dotted pair a date.
    expect(fields("[T:call] around [S:7.03 at 10:00]").startTime).toBe(
      "19:03:00"
    );
    expect(fields("[T:send] before [U:9.05 at 10:00]").dueDate).toBe(
      "2026-10-24"
    );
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

  test.each([
    ["Task for Sam to review", "Task for Sam to review"],
    ["Task for Sam tomorrow", "Task for Sam"],
    ["Task that needs two people", "Task that needs two people"],
    ["Task to buy milk", "buy milk"],
    ["Reminder for me to call mom", "call mom"],
    ["Reminder that the plumber comes tomorrow", "the plumber comes"],
    ["Reminder from the dentist: floss", "floss"],
    [
      "A task with a really long name that goes on past the end of the first line and then keeps going to a third one so it has to be cut",
      "A task with a really long name that goes on past the end of the first line and then keeps going to a third one so it has to be cut",
    ],
    [
      "buy spare school leggings Ava navy size 6 Mia navy size 6 before Monday",
      "buy spare school leggings Ava navy size 6 Mia navy size 6",
    ],
  ])("keeps the words the title needs in %s", (input, title) => {
    const result = parse(input, { now, tags: TAGS });
    expect([result.title, result.description]).toEqual([title, null]);
  });

  test("anchors a clock qualified by early tonight to the same day", () => {
    const evening = Temporal.ZonedDateTime.from(
      "2026-12-04T19:41:00-05:00[America/New_York]"
    );
    const result = parse("Call Mom 6pm early tonight", { now: evening });
    expect(result.startDate?.toString()).toBe("2026-12-04");
  });

  test.each([
    ["Errands", "Errands", "Errands", null],
    ["Side project tomorrow", "Side project", "Side project", "2026-10-24"],
    ["Christmas", "Christmas", undefined, "2026-12-25"],
    ["Christmas #home", "Christmas", "Home", "2026-12-25"],
    ["#home", "", "Home", null],
    ["Phantom task", "Phantom task", undefined, null],
    ["The printer is out of ink", "The printer is out of ink", undefined, null],
    [
      "The printer is out of ink - work",
      "The printer is out of ink",
      "Work",
      null,
    ],
    [
      "home tomorrow, the keys are under the mat",
      "the keys are under the mat",
      "Home",
      "2026-10-24",
    ],
    ["errands: the list", "the list", "Errands", null],
    ["work: the thing for 30m", "the thing", "Work", null],
    ["work: for 30m", "work", "Work", null],
    ["todo: errands", "errands", "Errands", null],
    ["#home, christmas", "christmas", "Home", "2026-12-25"],
    ["Tomorrow at", "Tomorrow at", undefined, "2026-10-24"],
    ["#", "", undefined, null],
  ])("%s has no title words", (input, title, tag, date) => {
    const result = parse(input, { now, tags: TAGS });
    expect([
      result.title,
      result.description,
      result.tags[0]?.name,
      result.startDate?.toString() ?? null,
    ]).toEqual([title, null, tag, date]);
  });

  test("a link alone leaves the title to its page", () => {
    expect(parse("https://example.com/recipe", { now }).title).toBe("");
  });

  test.each([
    ["Meet Dom at 9.15", "Meet Dom", "2026-10-24", "09:15:00", null],
    // "for 7" names the alarm's setting, not when to do the task (SPEC.md).
    ["set alarm for 7", "set alarm for 7", null, null, null],
    ["Buy stamps 3", "Buy stamps 3", null, null, null],
    ["Buy stamps 1", "Buy stamps 1", null, null, null],
    ["email bob 2", "email bob 2", null, null, null],
    ["Chapter 3", "Chapter 3", null, null, null],
    ["iPhone 17", "iPhone 17", null, null, null],
    ["Buy 2 lightbulbs", "Buy 2 lightbulbs", null, null, null],
    ["Q3 review", "Q3 review", null, null, null],
    ["Review chapter 4", "Review chapter 4", null, null, null],
    ["call mom at 4", "call mom", "2026-10-23", "16:00:00", null],
    ["gym 6-7pm", "gym", "2026-10-23", "18:00:00", null],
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

test.each([
  ["[M:half a thought]", "half a thought"],
  ["[T:run] for [M:half a mile] [S:tomorrow]", "run for half a mile"],
])("a length that says no time stays in the title: %s", (marked, title) => {
  const result = fields(marked);
  expect([result.title, result.durationMinutes]).toEqual([title, null]);
});

test.each([
  ["[T:Buy stamps] [S:3]", "Buy stamps 3"],
  ["[T:email bob] [U:2]", "email bob 2"],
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
  ["[T:call mom] at [S:4]", "call mom", "16:00:00", null],
  ["[T:call mom] @[S:4]", "call mom", "16:00:00", null],
  ["[T:dinner] [S:tmrw] [S:7]", "dinner", "19:00:00", null],
  ["[T:standup] [S:9] [M:15m]", "standup", "09:00:00", 15],
  ["[T:stretch] for [M:20]", "stretch", null, 20],
  ["[T:run the backup] [S:1530]", "run the backup", "15:30:00", null],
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
  expect([result.title, result.dueDate]).toEqual([
    "send report by 5",
    "2026-10-23",
  ]);
});

describe("splitRepeatTime", () => {
  /** The repeat span of `marked`, split, as markup of the whole text. */
  const split = (marked: string) => {
    const { spans, text } = parseMarkup(marked);
    return toMarkup(
      text,
      spans.flatMap((span) =>
        span.label === "R" ? splitRepeatTime(span) : [span]
      )
    );
  };

  test("splits a time of day off the end or the start of a repeat", () => {
    expect(split("[T:Standup] [R:every weekday 9am] [M:15m]")).toBe(
      "[T:Standup] [R:every weekday] [S:9am] [M:15m]"
    );
    expect(split("[T:Gym] [R:every monday at 6am]")).toBe(
      "[T:Gym] [R:every monday] [S:at 6am]"
    );
    expect(split("[T:Gym] [R:6am every monday]")).toBe(
      "[T:Gym] [S:6am] [R:every monday]"
    );
  });

  test("keeps a repeat with no time of its own whole", () => {
    expect(split("[T:Water plants] [R:every monday]")).toBe(
      "[T:Water plants] [R:every monday]"
    );
    expect(split("[T:Rent] [R:monthly on the 1st]")).toBe(
      "[T:Rent] [R:monthly on the 1st]"
    );
  });
});
