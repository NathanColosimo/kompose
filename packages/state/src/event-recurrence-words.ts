import { RRuleTemporal } from "rrule-temporal";
import { toText } from "rrule-temporal/totext";
import { Temporal } from "temporal-polyfill";
import type { EventRecurrencePattern } from "./google-event-recurrence";
import {
  GOOGLE_EVENT_WEEKDAYS,
  getPrimaryRecurrenceRule,
  lastWeekdayOf,
  weekdayCodeOf,
} from "./google-event-recurrence";

/** Adds the days a rule takes from the series' start. A year's own day isn't said. */
function addImplicitDays(
  options: ReturnType<RRuleTemporal["options"]>,
  start: Temporal.PlainDate | undefined
): void {
  if (!start) {
    return;
  }
  if (options.freq === "WEEKLY") {
    options.byDay ??= [weekdayCodeOf(start)];
  }
  if (options.freq === "MONTHLY" && !options.byDay) {
    options.byMonthDay ??= [start.day];
  }
  if (
    options.freq === "YEARLY" &&
    options.byMonth?.join(",") === String(start.month) &&
    options.byMonthDay?.join(",") === String(start.day)
  ) {
    options.byMonth = undefined;
    options.byMonthDay = undefined;
  }
}

/** What's after "Thu" and "Dec" in the names of days and months. */
const REST_OF_NAME = /(?<=\b[A-Z][a-z]{2})[a-z]+/gu;
/** After "the 1st and 15th", but not after "the last". */
const DAY_OF_MONTH = /(?<=\d[a-z]{2}) day of the month/u;
const FOR_TIMES = / for (?=\d+ time)/u;
const WEEKS_WITHOUT_DAYS = /(?<=\d weeks)(?! on)/u;

/** Describes a rule without expanding occurrences or contacting Google. */
export function describeEventRecurrence(params: {
  eventType?: string | null;
  recurringEventId?: string | null;
  rules: string[] | null | undefined;
  start?: Temporal.PlainDate;
  timeZone?: string;
}): string | null {
  const rules = params.rules ?? [];
  const rule = getPrimaryRecurrenceRule(rules);
  if (!rule) {
    if (params.eventType === "birthday") {
      return "Every year";
    }
    return params.recurringEventId ? "Repeats" : null;
  }
  try {
    const start = params.start;
    const date = start ?? Temporal.PlainDate.from("2000-01-01");
    const parsed = new RRuleTemporal({
      rruleString: rule,
      dtstart: date.toZonedDateTime(params.timeZone ?? "UTC"),
      temporal: Temporal,
    });
    const options = parsed.options();
    addImplicitDays(options, start);
    if (params.timeZone && options.until) {
      options.until = options.until.withTimeZone(params.timeZone);
    }
    // Google puts it in many rules, and doesn't say it either.
    options.wkst = undefined;
    if (!params.timeZone) {
      options.count = undefined;
      options.until = undefined;
    }
    const described = new RRuleTemporal({ ...options, temporal: Temporal });
    const custom =
      rules.some(
        (line) => line.startsWith("RDATE") || line.startsWith("EXRULE")
      ) || rules.filter((line) => line.startsWith("RRULE:")).length > 1;
    const words = toText(described, "en", { excludeTzAbbreviation: true })
      .replaceAll(REST_OF_NAME, "")
      .replace(DAY_OF_MONTH, "")
      .replace(FOR_TIMES, ", ")
      // The library leaves out Monday to Friday of every 2 weeks.
      .replace(
        WEEKS_WITHOUT_DAYS,
        options.byDay?.length === 5 ? " on Mon–Fri" : ""
      )
      .replace("every", "Every");
    return custom ? `${words} (custom)` : words;
  } catch {
    return "Repeats (custom)";
  }
}

/** One monthly "On" choice: its label and the BYDAY / BYMONTHDAY it sets. */
interface MonthlyDayOption {
  byDay: string[];
  label: string;
  monthDays: string[];
  selected: boolean;
}

const sameList = (a: string[], b: string[]) => a.join(",") === b.join(",");
const BY_SET_POS = /(?:^|;)BYSETPOS=(?<position>-?\d)(?:;|$)/u;

/**
 * The monthly "On" choices for a series starting on `start`: its day of
 * the month ("Day 27"), its weekday of the month ("The 4th Fri"), and,
 * in its last week, the last one ("The last Fri"), as Google offers. A
 * rule set some other way ("The last weekday", "Day 15") comes first,
 * selected, so opening the editor never changes it.
 */
export function monthlyDayOptions(
  pattern: EventRecurrencePattern,
  rule: string | undefined,
  start: Temporal.PlainDate
): MonthlyDayOption[] {
  const code = weekdayCodeOf(start);
  const day = GOOGLE_EVENT_WEEKDAYS.find(({ value }) => value === code)?.label;
  const nth = Math.ceil(start.day / 7);
  const ordinal = ["1st", "2nd", "3rd", "4th"][nth - 1];
  const last = lastWeekdayOf(start);
  const choices = [
    { byDay: [], label: `Day ${start.day}`, monthDays: [] },
    ...(ordinal
      ? [
          {
            byDay: [`${nth}${code}`],
            label: `The ${ordinal} ${day}`,
            monthDays: [],
          },
        ]
      : []),
    ...(last
      ? [
          {
            byDay: [last],
            label: `The last ${day}`,
            monthDays: [],
          },
        ]
      : []),
  ];
  // The rule's own way of saying a choice counts as it ("BYMONTHDAY=7" is
  // Day 7, "BYDAY=SA;BYSETPOS=1" the 1st Sat); picking it then keeps the
  // rule's parts, so it changes nothing.
  const setPos = BY_SET_POS.exec(rule ?? "")?.[1];
  const sameAs = (choice: { byDay: string[]; monthDays: string[] }) => {
    if (choice.byDay.length === 0) {
      return (
        pattern.byDay.length === 0 &&
        (pattern.monthDays.length === 0 ||
          sameList(pattern.monthDays, [String(start.day)]))
      );
    }
    return (
      pattern.monthDays.length === 0 &&
      (sameList(choice.byDay, pattern.byDay) ||
        (setPos !== undefined &&
          sameList(
            choice.byDay,
            pattern.byDay.map((d) => `${setPos}${d}`)
          )))
    );
  };
  const options = choices.map((choice) =>
    sameAs(choice)
      ? {
          byDay: pattern.byDay,
          label: choice.label,
          monthDays: pattern.monthDays,
          selected: true,
        }
      : { ...choice, selected: false }
  );
  if (options.some((option) => option.selected)) {
    return options;
  }
  return [
    {
      byDay: pattern.byDay,
      label:
        describeEventRecurrence({ rules: rule ? [rule] : [], start }) ??
        "Custom days",
      monthDays: pattern.monthDays,
      selected: true,
    },
    ...options,
  ];
}
