import type { RespondToEventInput } from "@kompose/api/routers/google-cal/contract";
import type {
  DeleteScope,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
import type { EventAnswer } from "@kompose/google-cal/event-guests";
import { ANSWER_WORDS } from "@kompose/google-cal/event-guests";
import type { RecurrenceScope } from "@kompose/google-cal/schema";

export interface RecurrenceScopeOption<TValue extends string = string> {
  label: string;
  value: TValue;
}

// Narrowest first, the same order everywhere.
export const RECURRENCE_SCOPE_OPTIONS: readonly RecurrenceScopeOption<RecurrenceScope>[] =
  [
    { label: "Only this occurrence", value: "this" },
    { label: "This and following", value: "following" },
    { label: "Entire series", value: "all" },
  ] as const;

/** True for both answers: the quieter one is Google's `externalOnly`. */
export const ALWAYS_EMAILED =
  "Guests who don't use Google Calendar are always emailed.";

export const EMAIL_GUESTS_COPY = {
  description: `Google Calendar can email the guests about this change. ${ALWAYS_EMAILED}`,
  title: "Email the guests?",
} as const;

export const SCOPE_DIALOG_COPY = {
  answerEvent: {
    description: (answer: EventAnswer) =>
      `Answer “${ANSWER_WORDS[answer]}” to:`,
    title: "Answer recurring event",
  },
  deleteEvent: { description: "Delete:", title: "Delete recurring event" },
  deleteTask: { description: "Delete:", title: "Delete recurring task" },
  deleteTaskAlone: {
    description: "This can't be undone.",
    title: "Delete task?",
  },
  saveEvent: {
    description: "Apply your changes to:",
    title: "Save recurring event",
  },
  saveTask: {
    description: "Apply your changes to:",
    title: "Save recurring task",
  },
} as const;

/** Google keeps an answer for one meeting or for the whole series. */
export const ANSWER_SCOPE_OPTIONS: readonly RecurrenceScopeOption<
  RespondToEventInput["scope"]
>[] = [
  { label: "Only this occurrence", value: "this" },
  { label: "Entire series", value: "all" },
];

// Task updates and deletes offer the same two scopes.
const TASK_SCOPE_OPTIONS = [
  { label: "Only this occurrence", value: "this" },
  { label: "This and following", value: "following" },
] as const;

export const TASK_UPDATE_SCOPE_OPTIONS: readonly RecurrenceScopeOption<UpdateScope>[] =
  TASK_SCOPE_OPTIONS;

export const TASK_DELETE_SCOPE_OPTIONS: readonly RecurrenceScopeOption<DeleteScope>[] =
  TASK_SCOPE_OPTIONS;

export interface EventSaveChanges {
  calendarMoved: boolean;
  dateMoved: boolean;
  patternChanged: boolean;
  seriesRuleFailed?: boolean;
  seriesRuleLoaded: boolean;
}

/**
 * Entire series keeps the series' date; one occurrence can't change its
 * repeat; Google moves a series to another calendar only as a whole.
 */
export function eventSaveDisabledScopes(
  changes: EventSaveChanges
): Partial<Record<RecurrenceScope, boolean>> {
  if (!changes.seriesRuleLoaded) {
    return { all: true, following: true, this: true };
  }
  return {
    ...(changes.patternChanged ? { this: true } : {}),
    ...(changes.dateMoved ? { all: true } : {}),
    ...(changes.calendarMoved ? { following: true, this: true } : {}),
  };
}

export function eventSaveDescription(changes: EventSaveChanges): string {
  if (!changes.seriesRuleLoaded) {
    return changes.seriesRuleFailed
      ? "Couldn't load the series. Try again."
      : "Loading the series…";
  }
  if (changes.calendarMoved) {
    return changes.dateMoved
      ? "A new calendar applies to the entire series, which keeps its date. Save the new day and the new calendar separately."
      : "A new calendar applies to the entire series.";
  }
  if (changes.dateMoved) {
    return "Entire series keeps the series' date, so it can't apply a move to another day.";
  }
  if (changes.patternChanged) {
    return "A new repeat applies from this occurrence on, or to the entire series.";
  }
  return SCOPE_DIALOG_COPY.saveEvent.description;
}

export function chosenScope(
  pick: RecurrenceScope | null,
  preferred: RecurrenceScope,
  disabled: Partial<Record<RecurrenceScope, boolean>>
): RecurrenceScope {
  if (pick && !disabled[pick]) {
    return pick;
  }
  if (!disabled[preferred]) {
    return preferred;
  }
  // `preferred` when none is left: the dialog then says why and holds Save.
  return (
    RECURRENCE_SCOPE_OPTIONS.find((option) => !disabled[option.value])?.value ??
    preferred
  );
}
