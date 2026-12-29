import type {
  DeleteScope,
  UpdateScope,
} from "@kompose/api/routers/task/contract";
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

export const SCOPE_DIALOG_COPY = {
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
  /**
   * Google has no "this and following": the server adds the rest as a new
   * series, which the user would then organize, with all the guests.
   */
  othersMeeting: boolean;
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
    ...(changes.othersMeeting ? { following: true } : {}),
    ...(changes.calendarMoved ? { following: true, this: true } : {}),
  };
}

/** Follows what the question says of the other scopes. */
export const followingNote = ({
  othersMeeting,
}: Pick<EventSaveChanges, "othersMeeting">) =>
  othersMeeting ? " This and following is for the organizer only." : "";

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
  if (changes.othersMeeting && changes.patternChanged) {
    return changes.dateMoved
      ? "A new repeat applies to the entire series, which keeps its date. This and following is for the organizer only. Save the new day and the new repeat separately."
      : "A new repeat applies to the entire series. This and following is for the organizer only.";
  }
  if (changes.dateMoved) {
    return `Entire series keeps the series' date, so it can't apply a move to another day.${followingNote(changes)}`;
  }
  if (changes.patternChanged) {
    return "A new repeat applies from this occurrence on, or to the entire series.";
  }
  return changes.othersMeeting
    ? "This and following is for the organizer only."
    : SCOPE_DIALOG_COPY.saveEvent.description;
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
  // The same choice when none is left, as while the series loads: the dialog
  // then says why and holds Save.
  return (
    RECURRENCE_SCOPE_OPTIONS.find((option) => !disabled[option.value])?.value ??
    pick ??
    preferred
  );
}
