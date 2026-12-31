import { describe, expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import {
  describeEventRecurrence,
  monthlyDayOptions,
} from "./event-recurrence-words";
import { parseGoogleEventRecurrenceRule } from "./google-event-recurrence";

describe("repeat descriptions", () => {
  test("names implicit weekdays and explicit monthly positions", () => {
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=WEEKLY"],
        start: Temporal.PlainDate.from("2026-11-07"),
      })
    ).toBe("Every week on Sat");
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=MONTHLY;INTERVAL=2;BYDAY=2TU"],
      })
    ).toBe("Every 2 months on 2nd Tue");
  });

  test("includes the end when requested, in the series' timezone", () => {
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=DAILY;COUNT=5"],
        timeZone: "UTC",
      })
    ).toBe("Every day, 5 times");
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=DAILY;UNTIL=20270211T020000Z"],
        timeZone: "America/New_York",
      })
    ).toContain("Feb 10, 2027");
    expect(
      describeEventRecurrence({ rules: ["RRULE:FREQ=DAILY;COUNT=5"] })
    ).toBe("Every day");
  });

  test("a date-only end stays on its calendar date west of UTC", () => {
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=DAILY;UNTIL=20270211"],
        timeZone: "America/New_York",
      })
    ).toBe("Every day until Feb 11, 2027");
  });

  test("one of Google's own, short enough for a line", () => {
    expect(
      describeEventRecurrence({
        rules: [
          "RRULE:FREQ=WEEKLY;WKST=SU;UNTIL=20280101T045959Z;INTERVAL=2;BYDAY=TH",
        ],
        timeZone: "America/New_York",
      })
    ).toBe("Every 2 weeks on Thu until Dec 31, 2027");
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR;COUNT=3"],
        timeZone: "UTC",
      })
    ).toBe("Every 2 weeks on Mon–Fri, 3 times");
    const birthday = Temporal.PlainDate.from("2026-12-31");
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=31"],
        start: birthday,
      })
    ).toBe("Every year");
    expect(
      describeEventRecurrence({ rules: ["RRULE:FREQ=YEARLY"], start: birthday })
    ).toBe("Every year");
    expect(
      describeEventRecurrence({ rules: ["RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15"] })
    ).toBe("Every month on the 1st and 15th");
    expect(
      describeEventRecurrence({ rules: ["RRULE:FREQ=MONTHLY;BYMONTHDAY=-1"] })
    ).toBe("Every month on the last day of the month");
  });

  test("yearly day selectors do not invent a month or day", () => {
    const start = Temporal.PlainDate.from("2026-11-01");
    const monthDay = describeEventRecurrence({
      rules: ["RRULE:FREQ=YEARLY;BYMONTHDAY=1"],
      start,
    });
    expect(monthDay).toBe("Every year on the 1st");
    const yearDay = describeEventRecurrence({
      rules: ["RRULE:FREQ=YEARLY;BYYEARDAY=100"],
      start,
    });
    expect(yearDay).not.toContain("Nov");
    expect(yearDay).not.toContain("1st");
  });

  test("marks additional rules and dates as custom", () => {
    expect(
      describeEventRecurrence({
        rules: ["RRULE:FREQ=WEEKLY", "RDATE:20261111"],
      })
    ).toEndWith(" (custom)");
    expect(describeEventRecurrence({ rules: ["RRULE:FREQ=UNKNOWN"] })).toBe(
      "Repeats (custom)"
    );
  });

  test("distinguishes a missing master from a one-off event", () => {
    expect(
      describeEventRecurrence({ rules: [], recurringEventId: "series" })
    ).toBe("Repeats");
    expect(describeEventRecurrence({ rules: [], eventType: "birthday" })).toBe(
      "Every year"
    );
    expect(describeEventRecurrence({ rules: [] })).toBeNull();
  });
});

describe("monthly choices", () => {
  const choices = (rule: string, date = "2026-11-07") =>
    monthlyDayOptions(
      parseGoogleEventRecurrenceRule(rule),
      rule,
      Temporal.PlainDate.from(date)
    );

  test("offers the start's day and weekday, including a last weekday", () => {
    expect(choices("RRULE:FREQ=MONTHLY").map((x) => x.label)).toEqual([
      "Day 7",
      "The 1st Sat",
    ]);
    expect(
      choices("RRULE:FREQ=MONTHLY;BYDAY=-1FR", "2026-11-27")
        .filter((x) => x.selected)
        .map((x) => x.label)
    ).toEqual(["The last Fri"]);
  });

  test("keeps an imported day expression when its matching choice is selected", () => {
    const options = choices("RRULE:FREQ=MONTHLY;BYDAY=SA;BYSETPOS=1");
    expect(options.map((option) => option.label)).toEqual([
      "Day 7",
      "The 1st Sat",
    ]);
    const selected = options.find((option) => option.selected);
    expect(selected?.label).toBe("The 1st Sat");
    expect(selected?.byDay).toEqual(["SA"]);
    expect(selected?.monthDays).toEqual([]);
  });

  test("a rule with several positions isn't read as the first of them", () => {
    const options = choices("RRULE:FREQ=MONTHLY;BYDAY=SA;BYSETPOS=1,3");
    expect(options[0]).toMatchObject({ byDay: ["SA"], selected: true });
    expect(options.find((x) => x.label === "The 1st Sat")?.selected).toBe(
      false
    );
  });

  test("keeps a custom rule as its own selected choice", () => {
    const selected = choices("RRULE:FREQ=MONTHLY;BYMONTHDAY=1,15")[0];
    expect(selected?.selected).toBe(true);
    expect(selected?.monthDays).toEqual(["1", "15"]);
    expect(selected?.label).toContain("1st");
    expect(selected?.label).toContain("15th");
  });
});
