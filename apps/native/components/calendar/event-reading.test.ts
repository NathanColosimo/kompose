import { describe, expect, test } from "bun:test";
import { readEventTitle, readOnDay } from "@kompose/state/event-reading";
import { readingWithout } from "@kompose/state/reading-without";
import { parsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import type { CreateEventDraft } from "@/components/calendar/calendar-editor-types";
import { withEventEdits } from "@/components/calendar/event-times";

const timeZone = "America/New_York";
// A Wednesday.
const now = Temporal.ZonedDateTime.from(
  "2026-12-02T09:00:00-05:00[America/New_York]"
);

/** A 30-minute event at 3:00 PM on `day`, as an empty slot opens one. */
function slot(day: string): CreateEventDraft {
  return {
    allDay: false,
    calendar: { accountId: "account", calendarId: "calendar" },
    description: "",
    endDate: Temporal.PlainDate.from(day),
    endTime: Temporal.PlainTime.from("15:30"),
    location: "",
    mode: "create",
    recurrence: [],
    startDate: Temporal.PlainDate.from(day),
    startTime: Temporal.PlainTime.from("15:00"),
    summary: "",
  };
}

/**
 * The title a typed text saves as, when the event is and how it repeats,
 * typed today in the slot on `day`, with the chips in `without` taken off.
 */
function reading(marked: string, day = "2026-12-02", without: string[] = []) {
  const { spans, text } = parseMarkup(marked);
  const initial = slot(day);
  const task = parsedTask(text, now, spans, [], []);
  const read = readOnDay(task, initial, now);
  const { draft, title } = readEventTitle(
    initial,
    readingWithout(read, new Set(without), now),
    timeZone
  );
  return {
    allDay: draft.allDay,
    end: `${draft.endDate} ${draft.endTime}`,
    repeat: draft.recurrence,
    start: `${draft.startDate} ${draft.startTime}`,
    title,
  };
}

describe("readEventTitle", () => {
  test("leaves out the request and the words introducing the schedule", () => {
    expect(
      reading(
        "[F:remind me to] [T:have lunch with Ana] on [S:friday at 1pm] for [M:45m]"
      ).title
    ).toBe("have lunch with Ana");
  });

  test("sets the day, the start and the length, and keeps the rest as the title", () => {
    expect(reading("[T:Lunch with Ana] [S:Friday 1pm] [M:45m]")).toEqual({
      allDay: false,
      end: "2026-12-04 13:45:00",
      repeat: [],
      start: "2026-12-04 13:00:00",
      title: "Lunch with Ana",
    });
  });

  test("keeps the slot's time for a day alone, and its length for a time alone", () => {
    expect(reading("[T:Team offsite] [S:next tuesday]")).toMatchObject({
      end: "2026-12-08 15:30:00",
      start: "2026-12-08 15:00:00",
      title: "Team offsite",
    });
    expect(reading("[T:Dentist] at [S:10am]")).toMatchObject({
      end: "2026-12-02 10:30:00",
      start: "2026-12-02 10:00:00",
      title: "Dentist",
    });
  });

  test("puts a time alone on the slot's day, except that today's past times are tomorrow's", () => {
    expect(reading("[T:Call] at [S:9am]", "2026-12-05")).toMatchObject({
      start: "2026-12-05 09:00:00",
      title: "Call",
    });
    expect(
      reading("[T:Night shift] [S:11:30pm-1am]", "2026-12-01")
    ).toMatchObject({
      end: "2026-12-02 01:00:00",
      start: "2026-12-01 23:30:00",
    });
    expect(reading("[T:Call] at [S:8am]")).toMatchObject({
      start: "2026-12-03 08:00:00",
    });
    expect(reading("[T:Call] [S:tomorrow 9am]", "2026-12-05")).toMatchObject({
      start: "2026-12-03 09:00:00",
    });
  });

  test("ends the next day when the length runs past midnight", () => {
    expect(reading("[T:Flight home] [S:11pm] [M:2h]")).toMatchObject({
      end: "2026-12-03 01:00:00",
      start: "2026-12-02 23:00:00",
      title: "Flight home",
    });
  });

  test("leaves tags and other words an event has no field for in the title", () => {
    expect(
      reading("[T:Review] [S:thursday 2pm] [D:high priority] [G:#work]").title
    ).toBe("Review high priority #work");
  });

  test("leaves a number alone in the title, at the slot's time", () => {
    for (const marked of [
      "[T:Review chapter] [S:4]",
      "[T:Buy stamps] [M:30]",
    ]) {
      expect(reading(marked)).toMatchObject({
        end: "2026-12-02 15:30:00",
        start: "2026-12-02 15:00:00",
        title: parseMarkup(marked).text,
      });
    }
  });

  test("reads nothing from a title that would be empty", () => {
    expect(reading("[S:Lunch]")).toEqual({
      allDay: false,
      end: "2026-12-02 15:30:00",
      repeat: [],
      start: "2026-12-02 15:00:00",
      title: null,
    });
    expect(reading("[R:every Monday]").repeat).toEqual([]);
  });
});

describe("whole days and ranges in a new event's title", () => {
  test("takes the whole day when it says so", () => {
    expect(reading("[T:Offsite] [S:tomorrow all day]")).toEqual({
      allDay: true,
      repeat: [],
      end: "2026-12-03 null",
      start: "2026-12-03 null",
      title: "Offsite",
    });
  });

  test("runs from the first day of a range to its last", () => {
    expect(reading("[T:Trip to Vermont] [S:dec 19-21]")).toEqual({
      allDay: true,
      repeat: [],
      end: "2026-12-21 null",
      start: "2026-12-19 null",
      title: "Trip to Vermont",
    });
  });

  test("ends past midnight, or days later, at the range's end", () => {
    expect(reading("[T:Karaoke] [R:10:30pm til 1am fri]")).toMatchObject({
      allDay: false,
      end: "2026-12-05 01:00:00",
      start: "2026-12-04 22:30:00",
      title: "Karaoke",
    });
    expect(reading("[T:Hackathon] [S:fri 6pm] - [U:sun 6pm]")).toMatchObject({
      end: "2026-12-06 18:00:00",
      start: "2026-12-04 18:00:00",
      title: "Hackathon",
    });
  });

  test("keeps the filler as the title when it's all there is", () => {
    expect(reading("[F:OOO] [S:dec 22 - jan 2]")).toMatchObject({
      allDay: true,
      repeat: [],
      end: "2027-01-02 null",
      title: "OOO",
    });
  });
});

describe("what an event's title says that a task's doesn't", () => {
  test("takes the whole day from all-day words the model left in the title", () => {
    expect(reading("[T:Offsite all day] [S:friday]")).toEqual({
      allDay: true,
      repeat: [],
      end: "2026-12-04 null",
      start: "2026-12-04 null",
      title: "Offsite",
    });
  });

  test("spans weekdays in a row, once, rather than repeating on them", () => {
    expect(reading("[T:Conference] [R:mon-wed]")).toEqual({
      allDay: true,
      repeat: [],
      end: "2026-12-09 null",
      start: "2026-12-07 null",
      title: "Conference",
    });
  });

  test("ends at a time after until", () => {
    for (const marked of ["[T:Focus] until [S:5]", "[T:Focus till] [S:5]"]) {
      expect(reading(marked)).toMatchObject({
        end: "2026-12-02 17:00:00",
        start: "2026-12-02 15:00:00",
        title: "Focus",
      });
    }
  });

  test("schedules a deadline, as an event has no deadline", () => {
    expect(reading("[T:Sync] - [U:fri 2pm]")).toMatchObject({
      start: "2026-12-04 14:00:00",
      title: "Sync",
    });
  });

  test("joins a date and a clock separated by the event name", () => {
    expect(reading("[S:12/14] - [T:Dr. Chen] - [U:2 PM]")).toMatchObject({
      start: "2026-12-14 14:00:00",
      title: "Dr. Chen",
    });
  });

  test("keeps a year that named the event", () => {
    expect(reading("[F:Just] [T:Dance] [S:2026 at 4pm]")).toMatchObject({
      start: "2026-12-02 16:00:00",
      title: "Just Dance 2026",
    });
    expect(reading("[S:2027] [T:strategy workshop]").title).toBe(
      "2027 strategy workshop"
    );
  });

  test("reads an hour range the model split in two", () => {
    expect(reading("[T:Prep 2] - [U:4pm]")).toMatchObject({
      end: "2026-12-02 16:00:00",
      start: "2026-12-02 14:00:00",
      title: "Prep",
    });
  });

  test("has dinner at 8 in the evening", () => {
    expect(reading("[T:Dinner] at [S:8]").start).toBe("2026-12-02 20:00:00");
    // 8 this morning is past, but tonight's isn't.
    expect(reading("[T:Dinner] [S:8-10]")).toMatchObject({
      end: "2026-12-02 22:00:00",
      start: "2026-12-02 20:00:00",
    });
    expect(reading("[T:Dinner] [S:tonight at 8]").start).toBe(
      "2026-12-02 20:00:00"
    );
    expect(reading("[T:Dinner] [S:Friday 8-10am]").start).toBe(
      "2026-12-04 08:00:00"
    );
    expect(reading("[T:Drinks] [S:Friday 9-1]")).toMatchObject({
      end: "2026-12-05 01:00:00",
      start: "2026-12-04 21:00:00",
    });
    expect(reading("[T:Dinner] at [S:8 on Dec 19]").start).toBe(
      "2026-12-19 20:00:00"
    );
  });

  test("runs from one day to another", () => {
    expect(reading("[T:Vacation] from [S:Monday until Friday]")).toMatchObject({
      allDay: true,
      end: "2026-12-11 null",
      start: "2026-12-07 null",
    });
    expect(reading("[T:Trip] [S:friday 4pm to monday]")).toMatchObject({
      end: "2026-12-07 16:00:00",
      start: "2026-12-04 16:00:00",
    });
    expect(
      reading("[T:Camping] [S:Friday at noon] - [U:Monday]")
    ).toMatchObject({
      end: "2026-12-07 12:00:00",
      title: "Camping",
    });
    expect(
      reading("[T:Freeze] from [S:Fri 5pm] to [S:next Thu 5pm]")
    ).toMatchObject({
      end: "2026-12-10 17:00:00",
      title: "Freeze",
    });
    // A deadline isn't when the event ends.
    expect(
      reading("[T:Practice] [S:tomorrow 4pm], slides due [U:Monday]").end
    ).toBe("2026-12-03 16:30:00");
  });

  test("keeps 1:1 in the title, not as one o'clock", () => {
    expect(reading("[R:Weekly 1:1 Tues 2pm]")).toEqual({
      allDay: false,
      end: "2026-12-08 14:30:00",
      repeat: ["RRULE:FREQ=WEEKLY"],
      start: "2026-12-08 14:00:00",
      title: "Weekly 1:1",
    });
    expect(reading("[T:Ana] [S:Tues 1:1]").title).toBe("Ana 1:1");
  });

  test("keeps an exam name and distinguishes a lowercase weekday", () => {
    expect(reading("[S:SAT] [T:prep]")).toMatchObject({
      start: "2026-12-02 15:00:00",
      title: "SAT prep",
    });
    expect(reading("[S:sat] [T:prep]").start).toBe("2026-12-05 15:00:00");
  });

  test("keeps context beside an explicit clock", () => {
    expect(reading("[T:walk] [S:after dinner at] [S:8]")).toMatchObject({
      start: "2026-12-02 20:00:00",
      title: "walk after dinner",
    });
    expect(reading("[S:2026-12-15 lunch at 1pm]")).toMatchObject({
      start: "2026-12-15 13:00:00",
      title: "lunch",
    });
  });

  test("reads a continuous range from an all-day title or adjacent days", () => {
    expect(
      reading("[T:Warehouse closed Friday to Sunday all day]")
    ).toMatchObject({
      start: "2026-12-04 null",
      end: "2026-12-06 null",
      title: "Warehouse closed",
      allDay: true,
    });
    expect(reading("[T:Car in shop] [S:today and tomorrow]")).toMatchObject({
      start: "2026-12-02 null",
      end: "2026-12-03 null",
      allDay: true,
    });
  });

  test("keeps a meal the model read as noon as the title", () => {
    expect(reading("[S:Lunch on Christmas Day]")).toMatchObject({
      start: "2026-12-25 12:00:00",
      title: "Lunch",
    });
    expect(
      reading("[S:Lunch on Christmas Day until 2pm] [T:with Ann]")
    ).toMatchObject({
      start: "2026-12-25 12:00:00",
      end: "2026-12-25 14:00:00",
      title: "Lunch with Ann",
    });
    expect(reading("[S:friday lunch until 2pm] [T:with Ann]")).toMatchObject({
      start: "2026-12-04 12:00:00",
      end: "2026-12-04 14:00:00",
      title: "lunch with Ann",
    });
    expect(reading("at [S:lunch tomorrow]")).toMatchObject({
      start: "2026-12-03 12:00:00",
      title: "lunch",
    });
    expect(reading("[S:friday 1pm lunch until 2pm]")).toMatchObject({
      start: "2026-12-04 13:00:00",
      end: "2026-12-04 14:00:00",
      title: "lunch",
    });
  });

  test("keeps all day when the repeat is taken off, and gives it back with the day", () => {
    expect(
      reading("[T:Offsite] [R:every Monday] [F:all day]", "2026-12-02", [
        "repeat",
      ])
    ).toMatchObject({ allDay: true, start: "2026-12-07 null" });
    expect(
      reading("[T:Offsite] [S:tomorrow] [F:all day]", "2026-12-02", ["start"])
    ).toEqual({
      allDay: false,
      repeat: [],
      end: "2026-12-02 15:30:00",
      start: "2026-12-02 15:00:00",
      title: "Offsite tomorrow all day",
    });
  });
});

describe("a repeat in a new event's title", () => {
  test("repeats on a weekday of the month, with the repeat removable", () => {
    const marked = "[R:Last Friday of every month at 3pm] [T:demo]";
    expect(reading(marked)).toMatchObject({
      repeat: ["RRULE:FREQ=MONTHLY;BYDAY=-1FR"],
      start: "2026-12-25 15:00:00",
      title: "Demo",
    });
    expect(reading(marked, "2026-12-02", ["repeat"]).repeat).toEqual([]);
    expect(
      reading("[T:Book club] [R:first monday of every month]")
    ).toMatchObject({
      repeat: ["RRULE:FREQ=MONTHLY;BYDAY=1MO"],
      title: "Book club",
    });
  });

  test("repeats on the weekdays named, from the first of them", () => {
    expect(reading("[T:Standup] [R:every weekday 9am] [M:15m]")).toEqual({
      allDay: false,
      end: "2026-12-02 09:15:00",
      repeat: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"],
      start: "2026-12-02 09:00:00",
      title: "Standup",
    });
    expect(reading("[T:Yoga] [R:every Tue and Thu 6pm]")).toMatchObject({
      repeat: ["RRULE:FREQ=WEEKLY;BYDAY=TU,TH"],
      start: "2026-12-03 18:00:00",
      title: "Yoga",
    });
  });

  test("counts from the slot's day, not from today", () => {
    // Thursday of the week after: the Monday before it has gone by.
    expect(reading("[T:Standup] [R:every Monday]", "2026-12-10")).toMatchObject(
      { repeat: ["RRULE:FREQ=WEEKLY"], start: "2026-12-14 15:00:00" }
    );
    expect(
      reading("[T:Team sync] [R:every 2 weeks]", "2026-12-10")
    ).toMatchObject({
      repeat: ["RRULE:FREQ=WEEKLY;INTERVAL=2"],
      start: "2026-12-10 15:00:00",
      title: "Team sync",
    });
  });

  test("counts from the start it is given, when it has one", () => {
    expect(
      reading(
        "[T:Team sync] [R:every 2 weeks] starting [S:tomorrow]",
        "2026-12-10"
      )
    ).toMatchObject({
      repeat: ["RRULE:FREQ=WEEKLY;INTERVAL=2"],
      start: "2026-12-03 15:00:00",
    });
  });

  test("leaves the day of the month to the start when it is the start's", () => {
    expect(reading("[T:Pay rent] [R:monthly on the 1st]")).toMatchObject({
      repeat: ["RRULE:FREQ=MONTHLY"],
      start: "2027-01-01 15:00:00",
      title: "Pay rent",
    });
    // February has no 31st, so the series' first day isn't its day.
    expect(
      reading("[T:Close the books] [R:monthly on the 31st]", "2027-02-10")
    ).toMatchObject({
      repeat: ["RRULE:FREQ=MONTHLY;BYMONTHDAY=31"],
      start: "2027-02-28 15:00:00",
    });
  });

  test("ends after a number of times, or at the end of a day", () => {
    expect(reading("[T:Water plants] [R:daily for 10 days]").repeat).toEqual([
      "RRULE:FREQ=DAILY;COUNT=10",
    ]);
    // The last second of January 31 in New York.
    expect(reading("[T:Review] [R:every Sunday until Jan 31]").repeat).toEqual([
      "RRULE:FREQ=WEEKLY;UNTIL=20270201T045959Z",
    ]);
  });

  test("drops a deadline's words when it is where the repeat ends", () => {
    expect(
      reading("[T:Review] [R:every Sunday] through [U:January]")
    ).toMatchObject({
      repeat: ["RRULE:FREQ=WEEKLY;UNTIL=20270201T045959Z"],
      title: "Review",
    });
    // A deadline each time keeps its words.
    expect(reading("[T:Send invoice] [R:every Friday] by [U:noon]").title).toBe(
      "Send invoice by noon"
    );
  });

  test("joins the words of a split daily schedule", () => {
    expect(reading("[T:Stretch] [R:once] [S:a day at noon]").repeat).toEqual([
      "RRULE:FREQ=DAILY",
    ]);
    expect(reading("[T:Yoga] [R:every dayy at 6pm]").repeat).toEqual([
      "RRULE:FREQ=DAILY",
    ]);
  });

  test("leaves a repeat the model couldn't resolve in the title", () => {
    expect(reading("[T:Review subscriptions] [R:twice a year]")).toMatchObject({
      repeat: [],
      title: "Review subscriptions twice a year",
    });
    expect(
      reading("[T:Book club] [R:first business day of each month]")
    ).toMatchObject({
      repeat: [],
      title: "Book club first business day of each month",
    });
  });

  test("gives a time taken off back to the title as it was typed", () => {
    expect(
      reading("[T:Lunch with Sam] [S:tomorrow 1pm] for [M:1h]", "2026-12-02", [
        "start",
        "duration",
      ])
    ).toEqual({
      allDay: false,
      end: "2026-12-02 15:30:00",
      repeat: [],
      start: "2026-12-02 15:00:00",
      title: "Lunch with Sam tomorrow 1pm for 1h",
    });
  });

  test("keeps the time when the repeat is taken off", () => {
    const standup = {
      allDay: false,
      end: "2026-12-02 09:15:00",
      repeat: [],
      start: "2026-12-02 09:00:00",
      title: "Standup every weekday",
    };
    expect(
      reading("[T:Standup] [R:every weekday] [S:9am] [M:15m]", "2026-12-02", [
        "repeat",
      ])
    ).toEqual(standup);
    // As the model reads it: the time inside the repeat.
    expect(
      reading("[T:Standup] [R:every weekday 9am] [M:15m]", "2026-12-02", [
        "repeat",
      ])
    ).toEqual(standup);
  });

  test("keeps the day the repeat gave when the repeat is taken off", () => {
    // Opened on Monday the 7th; "9am" alone would be the next 9 AM.
    expect(
      reading("[T:Standup] [R:every weekday 9am] [M:15m]", "2026-12-07", [
        "repeat",
      ])
    ).toMatchObject({
      end: "2026-12-07 09:15:00",
      start: "2026-12-07 09:00:00",
    });
    // Opened on Monday, repeating on Tuesdays: Tuesday stays.
    expect(
      reading("[T:Standup] [R:every tuesday 9am]", "2026-12-07", ["repeat"])
    ).toMatchObject({ repeat: [], start: "2026-12-08 09:00:00" });
  });
});

test("a picked start moves the range unless the user also set its end", () => {
  const draft = {
    ...slot("2026-12-19"),
    allDay: true,
    endDate: Temporal.PlainDate.from("2026-12-21"),
    endTime: null,
    startTime: null,
  };
  const startDate = Temporal.PlainDate.from("2026-12-23");
  expect(
    withEventEdits(draft, { startDate }, timeZone).endDate.toString()
  ).toBe("2026-12-25");
  const endDate = startDate.add({ days: 1 });
  expect(withEventEdits(draft, { startDate, endDate }, timeZone).endDate).toBe(
    endDate
  );
});

test("a picked start time moves both the end date and the end clock", () => {
  const draft = {
    ...slot("2026-12-23"),
    startTime: Temporal.PlainTime.from("22:00"),
    endTime: Temporal.PlainTime.from("23:00"),
  };
  const moved = withEventEdits(
    draft,
    { startTime: Temporal.PlainTime.from("23:30") },
    timeZone
  );
  expect(moved.endDate.toString()).toBe("2026-12-24");
  expect(moved.endTime?.toString()).toBe("00:30:00");

  const endDate = Temporal.PlainDate.from("2026-12-25");
  const extended = withEventEdits(
    draft,
    { startTime: moved.startTime, endDate },
    timeZone
  );
  expect(extended.endDate).toBe(endDate);
  expect(extended.endTime?.toString()).toBe("00:30:00");
});
