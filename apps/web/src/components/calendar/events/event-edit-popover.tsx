"use client";

import type {
  CreateEventInput,
  RespondToEventInput,
} from "@kompose/api/routers/google-cal/contract";
import { pastelizeColor } from "@kompose/google-cal/colors";
import type { EventAnswer, GuestEdit } from "@kompose/google-cal/event-guests";
import {
  enterGuests,
  hasGuestsToEmail,
  isInvitation,
  NO_GUEST_EDIT,
} from "@kompose/google-cal/event-guests";
import type { MeetingLink } from "@kompose/google-cal/meeting";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type {
  Event as GoogleEvent,
  GuestChanges,
  RecurrenceScope,
  SendUpdates,
} from "@kompose/google-cal/schema";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import {
  describeEventRecurrence,
  monthlyDayOptions,
} from "@kompose/state/event-recurrence-words";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import type {
  EventRecurrencePattern,
  EventRecurrenceFrequency as Frequency,
} from "@kompose/state/google-event-recurrence";
import {
  buildGoogleEventRecurrenceRule,
  getPrimaryRecurrenceRule,
  parseGoogleEventRecurrenceRule,
  pickRecurrenceFrequency,
  recurrenceEndDay,
  recurrenceUntilValue,
  repeatChanged,
  setPrimaryRecurrenceRule,
  untilDefaultDay,
  weekdayCodeOf,
  weekOrdered,
} from "@kompose/state/google-event-recurrence";
import { withEditedTime } from "@kompose/state/google-event-times";
import {
  EVENT_CREATE_FAILURE_MESSAGE,
  SAVE_FAILURE_MESSAGE,
} from "@kompose/state/held-save";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useLocationSearch } from "@kompose/state/hooks/use-location-search";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { getMapsSearchUrl } from "@kompose/state/locations";
import { buildGoogleMeetConferenceData } from "@kompose/state/meeting";
import { notesText, readEventNotes } from "@kompose/state/notes";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  ANSWER_SCOPE_OPTIONS,
  chosenScope,
  eventSaveDescription,
  eventSaveDisabledScopes,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
} from "@kompose/state/recurrence-scope-options";
import { savedSeriesRecurrence } from "@kompose/state/series-edit";
import { useAtomValue, useSetAtom } from "jotai";
import {
  AlignLeft,
  ArrowUpRight,
  CalendarIcon,
  Clock,
  Lock,
  MapPin,
  Palette,
  Repeat,
  Square,
  SquareCheck,
  Video,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useTransition,
} from "react";
import type { UseFormSetValue } from "react-hook-form";
import { Controller, useForm, useFormState, useWatch } from "react-hook-form";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import { DatePicker } from "@/components/date-picker";
import {
  EditorActions,
  EditorDeleteButton,
  EditorLastRow,
  EditorRow,
  TEXT,
  VALUE,
} from "@/components/editor-row";
import { NotesField, NotesText } from "@/components/notes-field";
import type { ScopeDialogSubject } from "@/components/recurrence-scope-dialog";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
import {
  CountField,
  REPEAT_PANEL,
  RepeatEndOptions,
  RepeatFrequencies,
  RepeatWeekdays,
  repeatEnds,
} from "@/components/repeat-fields";
import { TITLE, TitleField } from "@/components/title-field";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Autocomplete,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TimePicker } from "@/components/ui/time-picker";
import { useDiscardQuestion } from "@/hooks/use-discard-question";
import { useEditorPlace } from "@/hooks/use-editor-place";
import {
  formatPlainDate,
  formatTimeString,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import { isPhoneAtom } from "@/state/sidebar";
import type {
  CalendarCreateFormInterop,
  CalendarCreateSharedFields,
} from "../event-creation/create-form-shared";
import { BlockMenuTrigger } from "./block-menu-trigger";
import { EmailGuestsBox } from "./email-guests-box";
import type { EventFormValues } from "./event-edit-utils";
import {
  asksToEmailGuests,
  buildTemporalPayload,
  eventFormChanged,
  eventForScope,
  eventScopeSubject,
  eventStartDay,
  eventWhen,
  moveEventFormStart,
  saveFacts,
} from "./event-edit-utils";
import { EventGuests } from "./event-guests";
import { InvitationAnswer } from "./invitation-answer";
import { recurringDeleteAtom } from "./recurring-delete-dialog";
import { SavingFields } from "./saving-fields";
import { useEventTitleReading } from "./use-event-title-reading";
import { useSendInvitations } from "./use-send-invitations";

interface EventEditPopoverProps {
  accountId: string;
  calendarId: string;
  children: ReactElement;
  end: Date;
  event?: GoogleEvent;
  /** Whether the popover is in create or edit mode. Defaults based on event presence. */
  mode?: "create" | "edit";
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
  readOnly?: boolean;
  readOnlyReason?: string | null;
  start: Date;
}

export type CloseSaveRequest =
  | { type: "none" }
  /**
   * The form can't be saved as is (it ends before it starts, or a guest
   * isn't an email address): stay open.
   */
  | { type: "invalid" }
  | {
      type: "save";
      /**
       * The form's edits; the scope is chosen in a dialog over the editor.
       */
      variables: UpdateGoogleEventInput;
      isRecurring: boolean;
      defaultScope: RecurrenceScope;
      /** Whether event data (non-calendar fields) were actually edited. */
      hasDataEdits: boolean;
      calendarChanged?: { destinationCalendarId: string };
      /** The repeat pattern changed: it can't apply to one occurrence. */
      patternChanged: boolean;
    }
  | {
      type: "create";
      payload: CreateEventInput;
    };

function buildSharedEndFields(
  startDate: Date | null,
  startTime: string,
  durationMinutes: number
): Pick<EventFormValues, "endDate" | "endTime"> {
  if (!(startDate && startTime)) {
    return { endDate: startDate, endTime: startTime };
  }
  const minutes =
    Number.isFinite(durationMinutes) && durationMinutes > 0
      ? Math.round(durationMinutes)
      : 30;
  const end = pickerDateToTemporal(startDate)
    .toPlainDateTime(startTime)
    .add({ minutes });
  return {
    endDate: temporalToPickerDate(end.toPlainDate()),
    endTime: end.toPlainTime().toString({ smallestUnit: "minute" }),
  };
}

function getSharedFieldsFromEventValues(
  values: EventFormValues
): CalendarCreateSharedFields {
  const startDate = values.startDate ?? values.endDate ?? null;
  let durationMinutes = 30;
  if (startDate && values.startTime && values.endTime) {
    const start = pickerDateToTemporal(startDate).toPlainDateTime(
      values.startTime
    );
    const end = pickerDateToTemporal(
      values.endDate ?? startDate
    ).toPlainDateTime(values.endTime);
    const minutes = Math.round(start.until(end).total("minutes"));
    if (minutes > 0) {
      durationMinutes = minutes;
    }
  }
  return {
    description: values.description,
    durationMinutes,
    startDate,
    startTime: values.startTime,
    title: values.summary,
  };
}

const UNIT_WORDS: Record<
  Exclude<Frequency, "none" | "custom">,
  [string, string]
> = {
  DAILY: ["day", "days"],
  MONTHLY: ["month", "months"],
  WEEKLY: ["week", "weeks"],
  YEARLY: ["year", "years"],
};

function RecurrenceEditor({
  allDay,
  endFrom,
  recurrenceRule,
  onChange,
  start,
  timeZone,
}: {
  /** An all-day series ends on a date; a timed one after that day. */
  allDay: boolean;
  /**
   * The day an end date defaults from and can't be before: the event's own
   * (an occurrence's, not its series' first, which can be years back).
   */
  endFrom: Temporal.PlainDate;
  recurrenceRule?: string;
  onChange: (rule: string | null) => void;
  /** The series' start: its weekday and day of the month are the defaults. */
  start: Temporal.PlainDate;
  /** The series' zone, where its end day is counted. */
  timeZone: string;
}) {
  const pattern = useMemo(
    () => parseGoogleEventRecurrenceRule(recurrenceRule),
    [recurrenceRule]
  );

  const emit = (next: EventRecurrencePattern) => {
    const nextRule = buildGoogleEventRecurrenceRule(next, recurrenceRule);
    if (nextRule !== (recurrenceRule ?? null)) {
      onChange(nextRule);
    }
  };

  const summary = recurrenceRule
    ? describeEventRecurrence({ rules: [recurrenceRule], start, timeZone })
    : null;

  return (
    <div className="space-y-3">
      {/* The rule in words, wrapping, so a long one reads in full. */}
      <div className="flex items-start gap-2 text-xs">
        <Repeat className="text-muted-foreground mt-px size-3.5 shrink-0" />
        <span className={summary ? "" : "text-muted-foreground"}>
          {summary ?? "Doesn't repeat"}
        </span>
      </div>

      <RepeatFrequencies
        onPick={(freq) => emit(pickRecurrenceFrequency(pattern, freq))}
        value={pattern.freq}
      />
      {pattern.freq === "none" || pattern.freq === "custom" ? null : (
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          Every
          <CountField
            label="Repeat every"
            max={99}
            onValue={(interval) => emit({ ...pattern, interval })}
            value={pattern.interval}
          />
          {UNIT_WORDS[pattern.freq][pattern.interval === 1 ? 0 : 1]}
        </div>
      )}

      <RepeatDays
        emit={emit}
        pattern={pattern}
        rule={recurrenceRule}
        start={start}
      />
      {/* A series that doesn't repeat has no end to pick. */}
      {pattern.freq === "none" || pattern.freq === "custom" ? null : (
        <RepeatEnds
          allDay={allDay}
          emit={emit}
          endFrom={endFrom}
          pattern={pattern}
          start={start}
          timeZone={timeZone}
        />
      )}
    </div>
  );
}

interface RepeatPartProps {
  emit: (next: EventRecurrencePattern) => void;
  pattern: EventRecurrencePattern;
  start: Temporal.PlainDate;
}

/** Which days a weekly or monthly series repeats on. */
function RepeatDays({
  emit,
  pattern,
  rule,
  start,
}: RepeatPartProps & { rule: string | undefined }) {
  // Weekly with no days picked repeats on the start's weekday: show it lit.
  const shownDays =
    pattern.byDay.length > 0 ? pattern.byDay : [weekdayCodeOf(start)];
  return (
    <>
      {pattern.freq === "WEEKLY" && (
        <RepeatWeekdays
          days={shownDays}
          onDays={(byDay) => emit({ ...pattern, byDay })}
          onToggle={(day) =>
            emit({
              ...pattern,
              byDay: shownDays.includes(day)
                ? shownDays.filter((shown) => shown !== day)
                : weekOrdered([...shownDays, day]),
            })
          }
        />
      )}

      {pattern.freq === "MONTHLY" && (
        <div className="space-y-2">
          <span className="text-muted-foreground text-xs">On</span>
          {/* The start's day, its weekday of the month, and in its last
              week the last one; a rule set another way first. */}
          <div className="grid grid-cols-2 gap-1.5">
            {monthlyDayOptions(pattern, rule, start).map((option) => (
              <Button
                aria-pressed={option.selected}
                className="h-8 text-xs"
                key={`${option.byDay}|${option.monthDays}`}
                onClick={() =>
                  emit({
                    ...pattern,
                    byDay: option.byDay,
                    monthDays: option.monthDays,
                  })
                }
                size="sm"
                type="button"
                variant={option.selected ? "default" : "outline"}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** When the series ends: never, on a date, or after a number of times. */
function RepeatEnds({
  allDay,
  emit,
  endFrom,
  pattern,
  timeZone,
}: RepeatPartProps & {
  allDay: boolean;
  endFrom: Temporal.PlainDate;
  timeZone: string;
}) {
  const [untilOpen, setUntilOpen] = useState(false);
  const untilDay =
    pattern.end.type === "until"
      ? recurrenceEndDay(pattern.end.date, timeZone)
      : null;
  const untilDate = untilDay ? temporalToPickerDate(untilDay) : undefined;
  const endType = pattern.end.type === "none" ? "never" : pattern.end.type;
  return (
    <div className="space-y-2">
      <RepeatEndOptions
        onPick={(end) => {
          setUntilOpen(end === "until");
          if (end === "never") {
            emit({ ...pattern, end: { type: "none" } });
          } else if (end === "until") {
            // Three months on, opened to change at once.
            emit({
              ...pattern,
              end: {
                date: recurrenceUntilValue(
                  untilDefaultDay(endFrom, timeZone),
                  allDay,
                  timeZone
                ),
                type: "until",
              },
            });
          } else {
            emit({ ...pattern, end: { count: 10, type: "count" } });
          }
        }}
        value={endType}
      />

      {pattern.end.type === "until" ? (
        <Popover onOpenChange={setUntilOpen} open={untilOpen}>
          <PopoverTrigger asChild>
            <Button
              className="h-8 gap-1.5 px-2 text-xs"
              type="button"
              variant="outline"
            >
              <CalendarIcon className="size-3.5" />
              {untilDay
                ? formatPlainDate(untilDay, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : "Pick a date"}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              defaultMonth={untilDate}
              // A series can't end before it starts (from here).
              disabled={{ before: temporalToPickerDate(endFrom) }}
              mode="single"
              onSelect={(date) => {
                if (date) {
                  emit({
                    ...pattern,
                    end: {
                      date: recurrenceUntilValue(
                        pickerDateToTemporal(date),
                        allDay,
                        timeZone
                      ),
                      type: "until",
                    },
                  });
                  setUntilOpen(false);
                }
              }}
              selected={untilDate}
            />
          </PopoverContent>
        </Popover>
      ) : null}

      {pattern.end.type === "count" ? (
        <div className="flex items-center gap-2 text-xs">
          <CountField
            label="Occurrences"
            max={MAX_OCCURRENCES}
            onValue={(count) =>
              emit({ ...pattern, end: { count, type: "count" } })
            }
            value={pattern.end.count}
          />
          <span className="text-muted-foreground">
            {pattern.end.count === 1 ? "time" : "times"}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Google Calendar's editor takes at most this many occurrences. */
const MAX_OCCURRENCES = 730;

/** A recurring event's save, waiting for its scope. */
type PendingSave = Omit<
  Extract<CloseSaveRequest, { type: "save" }>,
  "isRecurring" | "type"
>;

interface EventEditDialogState {
  pendingSave: PendingSave | null;
  scopeDialogOpen: boolean;
  /** The user's own pick in the scope dialog; null until they pick. */
  selectedScope: RecurrenceScope | null;
  /** The answer about emails: all, each time it's asked. Unset without guests. */
  sendUpdates: SendUpdates | undefined;
  simpleDeleteConfirmOpen: boolean;
}

type EventEditDialogAction =
  | { type: "open-simple-delete" }
  | { type: "set-simple-delete-open"; value: boolean }
  | {
      type: "open-scope-dialog";
      pendingSave: EventEditDialogState["pendingSave"];
    }
  | { type: "set-scope-dialog-open"; value: boolean }
  | { type: "set-selected-scope"; value: RecurrenceScope }
  | { type: "set-send-updates"; value: SendUpdates };

const eventEditDialogInitialState: EventEditDialogState = {
  pendingSave: null,
  scopeDialogOpen: false,
  selectedScope: null,
  sendUpdates: "all",
  simpleDeleteConfirmOpen: false,
};

function eventEditDialogReducer(
  state: EventEditDialogState,
  action: EventEditDialogAction
): EventEditDialogState {
  switch (action.type) {
    case "open-simple-delete":
      return { ...state, simpleDeleteConfirmOpen: true };
    case "set-simple-delete-open":
      return { ...state, simpleDeleteConfirmOpen: action.value };
    case "open-scope-dialog":
      return {
        ...state,
        pendingSave: action.pendingSave,
        scopeDialogOpen: true,
        selectedScope: null,
        sendUpdates: action.pendingSave?.variables.guests ? "all" : undefined,
      };
    case "set-scope-dialog-open":
      return { ...state, scopeDialogOpen: action.value };
    case "set-selected-scope":
      return { ...state, selectedScope: action.value };
    case "set-send-updates":
      return { ...state, sendUpdates: action.value };
    default:
      return action satisfies never;
  }
}

const SAVED_NOT_MOVED_MESSAGE =
  "Saved your changes, but couldn't move the event to the other calendar. Save to try again.";

/** See documents/event-popover.md for save, recurrence scope, and calendar move behavior. */
export function EventEditPopover({
  event,
  accountId,
  calendarId,
  start,
  end,
  children,
  mode: modeProp,
  readOnly = false,
  readOnlyReason,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: EventEditPopoverProps) {
  const mode = modeProp ?? (event ? "edit" : "create");

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (nextOpen: boolean) => {
      if (isControlled) {
        controlledOnOpenChange?.(nextOpen);
      } else {
        setInternalOpen(nextOpen);
      }
    },
    [isControlled, controlledOnOpenChange]
  );

  const { createEvent, updateEvent, deleteEvent, respondToEvent } =
    useGoogleEventMutations();
  const setRecurringDelete = useSetAtom(recurringDeleteAtom);
  const moveEvent = useMoveGoogleEventMutation();
  const [dialogState, dispatchDialog] = useReducer(
    eventEditDialogReducer,
    eventEditDialogInitialState
  );
  const {
    simpleDeleteConfirmOpen,
    scopeDialogOpen,
    pendingSave,
    selectedScope,
    sendUpdates,
  } = dialogState;

  // The form and scope dialog share the series query.
  const seriesMaster = useRecurringEventMaster({
    accountId,
    calendarId,
    enabled: open,
    event: event ?? null,
  });
  const seriesRuleLoaded = Boolean(
    event?.recurrence?.length || seriesMaster.ruleReady
  );
  const timeZone = useAtomValue(timezoneAtom);
  const seriesStatus = {
    seriesRuleFailed: seriesMaster.ruleFailed,
    seriesRuleLoaded,
  };

  const buildCloseSaveRequestRef = useRef<(() => CloseSaveRequest) | null>(
    null
  );

  // The editor stays open ("Saving…") until a save succeeds, so a failed
  // save keeps the edits. Escape and outside clicks wait too.
  const [isSaving, startSaving] = useTransition();
  const savingRef = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const resizeRequested = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const { content } = useEditorPlace(open, () => trigger.current);
  const holdForSave = useCallback(
    (save: Promise<unknown>) => {
      savingRef.current = true;
      startSaving(async () => {
        try {
          await save;
          setOpen(false);
        } catch {
          // The mutation reports the failure; keep the editor and its draft.
        } finally {
          savingRef.current = false;
        }
      });
    },
    [setOpen]
  );

  /** Write the edits, then the calendar move, both with `scope` and `emails`. */
  const saveEdits = useCallback(
    async (
      edits: Pick<
        PendingSave,
        "calendarChanged" | "hasDataEdits" | "variables"
      >,
      scope: RecurrenceScope,
      emails: SendUpdates
    ) => {
      const guests = edits.variables.guests && {
        ...edits.variables.guests,
        sendUpdates: emails,
      };
      if (edits.hasDataEdits) {
        await updateEvent.mutateAsync({
          ...edits.variables,
          guests,
          // Leave unchanged occurrence details out of series updates.
          event: eventForScope({
            edited: edits.variables.event,
            occurrence: event,
            scope,
          }),
          failureMessage: SAVE_FAILURE_MESSAGE,
          optimistic: false,
          recurrenceScope: scope,
        });
      }
      if (edits.calendarChanged && event) {
        await moveEvent.mutateAsync({
          accountId,
          calendarId,
          destinationCalendarId: edits.calendarChanged.destinationCalendarId,
          eventId: event.id,
          failureMessage: edits.hasDataEdits
            ? SAVED_NOT_MOVED_MESSAGE
            : SAVE_FAILURE_MESSAGE,
          scope,
          sendUpdates: guests?.sendUpdates,
        });
      }
    },
    [accountId, calendarId, event, moveEvent, updateEvent]
  );

  // The scope the save dialog shows and saves with, worked out each time
  // from the pending edit and the series as loaded now.
  const pendingFacts =
    pendingSave && event
      ? saveFacts({
          edited: pendingSave.variables.event,
          event,
          timeZone,
        })
      : { dateMoved: false };
  const saveScopeChanges: EventSaveChanges = {
    calendarMoved: Boolean(pendingSave?.calendarChanged),
    patternChanged: pendingSave?.patternChanged ?? false,
    ...pendingFacts,
    ...seriesStatus,
  };
  const saveDialog = {
    // Explain the choices disabled by the edit or a pending series load.
    description: eventSaveDescription(saveScopeChanges),
    disabled: eventSaveDisabledScopes(saveScopeChanges),
  };
  const saveScope = chosenScope(
    selectedScope,
    pendingSave?.defaultScope ?? "this",
    saveDialog.disabled
  );
  const saveAsks = asksToEmailGuests(pendingSave, event, saveScope);
  const commitPendingSave = useCallback(() => {
    if (!pendingSave) {
      return;
    }
    const save = saveEdits(
      pendingSave,
      saveScope,
      (saveAsks && sendUpdates) || "none"
    );
    // The save stays pending until the next one replaces it, so the
    // dialog's words don't change as it fades.
    holdForSave(save);
  }, [holdForSave, pendingSave, saveAsks, saveEdits, saveScope, sendUpdates]);

  const restoreTriggerFocus = useCallback((e: Event) => {
    e.preventDefault();
    trigger.current?.focus();
  }, []);

  const handleDelete = useCallback(() => {
    if (savingRef.current) {
      return;
    }
    if (!event) {
      return;
    }
    setOpen(false);
    if (event.recurringEventId || event.recurrence?.length) {
      const defaultScope = event.recurringEventId ? "this" : "all";
      // Asked outside this block, which a delete takes off the calendar.
      setRecurringDelete((before) => ({
        id: (before?.id ?? 0) + 1,
        open: true,
        target: {
          accountId,
          calendarId,
          defaultScope,
          event,
          onCloseAutoFocus: restoreTriggerFocus,
        },
      }));
    } else {
      dispatchDialog({ type: "open-simple-delete" });
    }
  }, [
    accountId,
    calendarId,
    event,
    restoreTriggerFocus,
    setOpen,
    setRecurringDelete,
  ]);

  const confirmSimpleDelete = useCallback(() => {
    if (!event) {
      return;
    }
    deleteEvent.mutate({
      accountId,
      calendarId,
      eventId: event.id,
      scope: "this",
    });
    dispatchDialog({ type: "set-simple-delete-open", value: false });
  }, [accountId, calendarId, deleteEvent, event]);

  const handleCancel = useCallback(() => {
    if (!savingRef.current) {
      setOpen(false);
    }
  }, [setOpen]);

  const hasChangesRef = useRef<(() => boolean) | null>(null);
  const { isAsking, onLeave, question } = useDiscardQuestion(
    {
      discard: handleCancel,
      hasChanges: () => !isSaving && hasChangesRef.current?.(),
    },
    // Only the command bar controls it, from its results.
    isControlled
  );

  const sendInvitations = useSendInvitations(contentRef);
  const { ask: askToSend } = sendInvitations;
  const handleSave = useCallback(async () => {
    if (savingRef.current) {
      return;
    }
    const request = buildCloseSaveRequestRef.current?.() ?? { type: "none" };
    if (request.type === "invalid") {
      // The form says why (it, or its repeat, ends before it starts).
      return;
    }
    if (request.type === "none") {
      setOpen(false);
      return;
    }

    if (request.type === "create") {
      holdForSave(
        createEvent.mutateAsync({
          ...request.payload,
          failureMessage: EVENT_CREATE_FAILURE_MESSAGE,
        })
      );
      return;
    }

    // A recurring event asks for the scope over the editor, which stays
    // open: Cancel goes back to it with the edits.
    if (request.isRecurring) {
      // The preferred scope is kept as is: the dialog shows the nearest
      // one available, and returns to it once it's on.
      dispatchDialog({
        pendingSave: {
          calendarChanged: request.calendarChanged,
          defaultScope: request.defaultScope,
          hasDataEdits: request.hasDataEdits,
          patternChanged: request.patternChanged,
          variables: request.variables,
        },
        type: "open-scope-dialog",
      });
      return;
    }

    const emails = asksToEmailGuests(request, event, "this")
      ? await askToSend()
      : "none";
    if (emails) {
      holdForSave(saveEdits(request, "this", emails));
    }
  }, [askToSend, createEvent, event, holdForSave, saveEdits, setOpen]);

  /** The question which meetings an answer is for; its words stay as it fades. */
  const [answerScope, setAnswerScope] = useState<
    Pick<RespondToEventInput, "response" | "scope"> & { open: boolean }
  >({ open: false, response: "accepted", scope: "this" });
  const sendAnswer = (
    response: EventAnswer,
    scope: RespondToEventInput["scope"]
  ) => {
    if (event) {
      const eventId = event.id;
      respondToEvent.mutate({
        accountId,
        calendarId,
        eventId,
        response,
        scope,
      });
    }
  };
  const handleAnswer = (response: EventAnswer) => {
    if (event?.recurringEventId) {
      setAnswerScope({ open: true, response, scope: "this" });
    } else {
      sendAnswer(response, "this");
    }
  };

  const dialogOver =
    scopeDialogOpen ||
    simpleDeleteConfirmOpen ||
    answerScope.open ||
    isAsking ||
    sendInvitations.asking;
  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      handleSave();
    },
    // Not behind a dialog over the editor (the scope or delete question):
    // there Cmd+Enter would re-ask and drop the choice made in it.
    { enabled: open && !readOnly && !dialogOver, enableOnFormTags: true },
    [dialogOver, handleSave, open, readOnly]
  );

  return (
    <>
      <Popover
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setOpen(true);
          }
        }}
        open={open}
      >
        {event && !isControlled ? (
          <BlockMenuTrigger
            actions={
              readOnly
                ? undefined
                : {
                    event,
                    delete: handleDelete,
                    duplicate: () =>
                      createEvent.mutate({
                        accountId,
                        calendarId,
                        event: {
                          colorId: event.colorId,
                          description: event.description,
                          end: event.end,
                          location: event.location,
                          start: event.start,
                          summary: event.summary,
                        },
                        failureMessage: "Couldn't duplicate the event.",
                      }),
                    resize: () => {
                      resizeRequested.current = true;
                      setOpen(true);
                    },
                  }
            }
            trigger={trigger}
          >
            {children}
          </BlockMenuTrigger>
        ) : (
          <PopoverTrigger asChild ref={trigger}>
            {children}
          </PopoverTrigger>
        )}
        <PopoverContent
          {...content}
          // Fits the space Radix measured, scrolling long notes rather than
          // running off screen.
          className="max-h-(--radix-popover-content-available-height) w-100 max-w-(--radix-popover-content-available-width) scroll-pb-16 space-y-3 overflow-y-auto p-4"
          data-editor={readOnly ? undefined : ""}
          onEscapeKeyDown={onLeave}
          // Clicks in a dialog over the editor land outside it.
          onInteractOutside={(e) => {
            if (dialogOver) {
              e.preventDefault();
            } else {
              onLeave(e);
            }
          }}
          // Editing, focus goes to the editor itself rather than its title
          // (selected, a keystroke would replace it): Tab starts inside,
          // and the calendar's shortcuts stay out of the dialog.
          onOpenAutoFocus={(e) => {
            if (mode !== "edit") {
              return;
            }
            e.preventDefault();
            if (resizeRequested.current) {
              resizeRequested.current = false;
              contentRef.current
                ?.querySelector<HTMLButtonElement>("#event-end-time")
                ?.click();
              return;
            }
            contentRef.current?.focus();
          }}
          ref={contentRef}
        >
          <SavingFields isSaving={isSaving}>
            <EventEditForm
              accountId={accountId}
              calendarId={calendarId}
              closeSaveRequestRef={buildCloseSaveRequestRef}
              dialogOver={dialogOver}
              end={end}
              event={event}
              hasChangesRef={hasChangesRef}
              isSaving={isSaving}
              key={event?.id ?? "create-event"}
              mode={mode}
              onAnswer={handleAnswer}
              onCancel={handleCancel}
              onDelete={handleDelete}
              onSave={handleSave}
              open={open}
              readOnly={readOnly}
              readOnlyReason={readOnlyReason}
              start={start}
            />
          </SavingFields>
          {question}
        </PopoverContent>
      </Popover>

      {sendInvitations.question}

      {/* Recurrence scope prompt over the editor (covers both save and move for recurring events). */}
      <RecurrenceScopeDialog
        // Says why each scope that's off is.
        description={saveDialog.description}
        disabledScopes={saveDialog.disabled}
        onConfirm={commitPendingSave}
        onOpenChange={(value) =>
          dispatchDialog({ type: "set-scope-dialog-open", value })
        }
        onValueChange={(value) =>
          dispatchDialog({ type: "set-selected-scope", value })
        }
        open={scopeDialogOpen}
        options={RECURRENCE_SCOPE_OPTIONS}
        subject={savedSubject(
          pendingSave,
          event,
          Boolean(pendingFacts.dateMoved),
          timeZone
        )}
        title={SCOPE_DIALOG_COPY.saveEvent.title}
        value={saveScope}
      >
        <EmailGuestsBox
          // For a color, only "This and following" asks.
          invisible={!saveAsks}
          onValueChange={(value) =>
            dispatchDialog({ type: "set-send-updates", value })
          }
          value={sendUpdates}
        />
      </RecurrenceScopeDialog>

      <RecurrenceScopeDialog
        description={SCOPE_DIALOG_COPY.answerEvent.description(
          answerScope.response
        )}
        // Nothing in Radix's tree opened it, so back to the editor by hand.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          contentRef.current?.focus();
        }}
        onConfirm={() => sendAnswer(answerScope.response, answerScope.scope)}
        onOpenChange={(value) =>
          setAnswerScope({ ...answerScope, open: value })
        }
        onValueChange={(scope) => setAnswerScope({ ...answerScope, scope })}
        open={answerScope.open}
        options={ANSWER_SCOPE_OPTIONS}
        title={SCOPE_DIALOG_COPY.answerEvent.title}
        value={answerScope.scope}
      />

      {/* Simple delete confirmation for non-recurring events */}
      <AlertDialog
        onOpenChange={(value) =>
          dispatchDialog({ type: "set-simple-delete-open", value })
        }
        open={simpleDeleteConfirmOpen}
      >
        <AlertDialogContent onCloseAutoFocus={restoreTriggerFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete event?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmSimpleDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function buildCreatePayload(
  values: EventFormValues,
  clampToStartIfNeeded: (
    s: Date | null,
    e: Date | null
  ) => { start: Date | null; end: Date | null },
  conferenceData: GoogleEvent["conferenceData"] | null | undefined,
  calendarTimeZone?: string
): CloseSaveRequest {
  const trimmedTitle = values.summary.trim();
  if (!trimmedTitle) {
    return { type: "none" };
  }

  const temporalPayload = buildTemporalPayload(values, clampToStartIfNeeded, {
    timeZone: values.recurrence?.length ? calendarTimeZone : undefined,
  });
  if (!temporalPayload) {
    return { type: "none" };
  }

  return {
    payload: {
      accountId: values.selectedAccountId,
      calendarId: values.selectedCalendarId,
      event: {
        attendees: values.guests.add.length
          ? values.guests.add.map((email) => ({ email }))
          : undefined,
        colorId: values.colorId ?? undefined,
        conferenceData: conferenceData ?? undefined,
        description: values.description?.trim() || undefined,
        end: temporalPayload.endPayload,
        location: values.location?.trim() || undefined,
        recurrence: values.recurrence?.length ? values.recurrence : undefined,
        start: temporalPayload.startPayload,
        summary: trimmedTitle,
      },
    },
    type: "create",
  };
}

/**
 * Sent when there is anyone to email, also with nobody added or removed: with
 * no `sendUpdates`, Google emails the guests who don't use Google Calendar.
 */
function guestChanges(
  { add, remove }: GuestEdit,
  event: GoogleEvent | undefined
): GuestChanges | undefined {
  if (add.length || hasGuestsToEmail(event)) {
    // "none" until the user is asked, which a color alone doesn't do.
    return { add, remove, sendUpdates: "none" };
  }
}

function buildEditPayload(
  values: EventFormValues,
  ctx: {
    accountId: string;
    calendarId: string;
    clampToStartIfNeeded: (
      s: Date | null,
      e: Date | null
    ) => { start: Date | null; end: Date | null };
    conferenceData: GoogleEvent["conferenceData"] | null | undefined;
    calendarTimeZone?: string;
    event: GoogleEvent | undefined;
    hasEdits: boolean;
    masterRecurrence: string[] | null | undefined;
    /** The user used the Repeat control. */
    recurrenceEdited: boolean;
    /** The zone the editor shows days in. */
    timeZone: string;
  }
): CloseSaveRequest {
  const calendarChanged = values.selectedCalendarId !== ctx.calendarId;
  if (!(ctx.hasEdits || calendarChanged)) {
    return { type: "none" };
  }
  const temporalPayload = buildTemporalPayload(
    values,
    ctx.clampToStartIfNeeded,
    {
      timeZone:
        values.recurrence?.length ||
        ctx.event?.recurringEventId ||
        ctx.event?.recurrence?.length ||
        ctx.masterRecurrence?.length
          ? (ctx.calendarTimeZone ?? ctx.timeZone)
          : undefined,
    }
  );
  if (!temporalPayload) {
    return { type: "none" };
  }

  const isRecurring = Boolean(
    ctx.event?.recurringEventId ||
      ctx.event?.recurrence?.length ||
      ctx.masterRecurrence?.length
  );
  const patternChanged = repeatChanged({
    edited: ctx.recurrenceEdited,
    recurrence: values.recurrence,
    source: ctx.event
      ? savedSeriesRecurrence(ctx.event, ctx.masterRecurrence)
      : [],
  });
  let defaultScope: RecurrenceScope = "all";
  if (ctx.event?.recurringEventId) {
    defaultScope = patternChanged ? "following" : "this";
  }

  const variables: UpdateGoogleEventInput = {
    accountId: ctx.accountId,
    calendarId: ctx.calendarId,
    event: {
      ...ctx.event,
      colorId: values.colorId ?? undefined,
      conferenceData: ctx.conferenceData ?? undefined,
      description: values.description ?? "",
      end: withEditedTime(ctx.event?.end, temporalPayload.endPayload),
      id: ctx.event?.id ?? "",
      location: values.location ?? "",
      recurrence: patternChanged ? values.recurrence : undefined,
      start: withEditedTime(ctx.event?.start, temporalPayload.startPayload),
      summary: values.summary.trim(),
    },
    eventId: ctx.event?.id ?? "",
    guests: guestChanges(values.guests, ctx.event),
  };

  return {
    calendarChanged: calendarChanged
      ? { destinationCalendarId: values.selectedCalendarId }
      : undefined,
    defaultScope,
    hasDataEdits: ctx.hasEdits,
    isRecurring,
    patternChanged,
    type: "save",
    variables,
  };
}

/** The first thing in an editor, one press away. */
function JoinButton({ label, url }: MeetingLink) {
  return (
    <Button asChild className="shrink-0" variant="outline">
      <a
        aria-label={`Join ${label}`}
        href={url}
        rel="noreferrer"
        target="_blank"
        title={`Join ${label}`}
      >
        <Video />
        Join
      </a>
    </Button>
  );
}

function EventColorButton({
  calendarColor,
  colorEntries,
  onSelectColor,
  selectedColorId,
}: {
  calendarColor: string | undefined;
  colorEntries: [string, { background?: string; foreground?: string }][];
  onSelectColor: (colorKey: string | undefined) => void;
  selectedColorId: string | undefined;
}) {
  const background =
    colorEntries.find(([key]) => key === selectedColorId)?.[1]?.background ??
    calendarColor;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          aria-label="Pick color"
          // A finger's 44px end before the title, or a tap on its first letter
          // would land here.
          className="focus-visible:ring-ring/50 phone:-mr-2 phone:-ml-5 phone:py-3.5 phone:pr-2 phone:pl-5 phone:after:inset-0 relative shrink-0 rounded-full outline-none after:absolute after:-inset-1.5 focus-visible:ring-2"
          type="button"
        >
          <span className="block size-4 rounded-full" style={{ background }} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-55">
        <div className="flex flex-wrap gap-2">
          {colorEntries.map(([colorKey, palette]) => {
            const isSelected = selectedColorId === colorKey;
            return (
              <button
                aria-label={`Color ${colorKey}`}
                aria-pressed={isSelected}
                className={cn(
                  "size-7 rounded-full border-2 transition",
                  isSelected ? "ring-primary ring-2 ring-offset-2" : ""
                )}
                key={colorKey}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectColor(colorKey);
                }}
                style={{
                  background: palette.background,
                  borderColor: palette.foreground,
                }}
                type="button"
              />
            );
          })}
          <Button
            aria-label="The calendar's color"
            aria-pressed={!selectedColorId}
            className="size-7 p-0 text-[10px]"
            onClick={() => onSelectColor(undefined)}
            type="button"
            variant="ghost"
          >
            <Palette className="size-4" />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function EventTitle({
  isCreateMode,
  onSave,
  onSummaryChange,
  readTitle,
  summary,
}: {
  isCreateMode: boolean;
  onSave: () => void;
  onSummaryChange: (value: string) => void;
  /** What it's saved as, when a part of `summary` was read as a time. */
  readTitle: string | null;
  summary: string;
}) {
  let note = readTitle && `Saves as ${readTitle}`;
  if (!summary.trim()) {
    note = "Try “Lunch with Ana Fri 1pm 45m”";
  }
  return (
    // A form of its own, so Enter saves from the title alone.
    <form
      className="min-w-0 flex-1"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <TitleField
        note={isCreateMode ? note : undefined}
        onValueChange={onSummaryChange}
        placeholder={isCreateMode ? "Event title (required)" : "Event title"}
        required={isCreateMode}
        value={summary}
      />
      <input hidden type="submit" />
    </form>
  );
}

const REPEATS_PREFIX = /^Repeats /u;
const FIRST_LETTER = /^./u;

/** "Repeats weekly on Mon" as the Repeat button says it: "Weekly on Mon". */
function repeatRuleLabel(
  recurrenceRule: string | undefined,
  seriesStart: Temporal.PlainDate | null
): string | null {
  const repeats = recurrenceRule
    ? describeEventRecurrence({
        rules: [recurrenceRule],
        start: seriesStart ?? undefined,
      })
    : null;
  return repeats
    ? repeats
        .replace(REPEATS_PREFIX, "")
        .replace(FIRST_LETTER, (c) => c.toUpperCase())
    : null;
}

/**
 * In place of the repeat when the series' rule didn't load: its repeat
 * can't be edited from a copy that may be old, so say so and offer to load
 * it again.
 */
function RepeatRetryButton({
  besideRule,
  onRetry,
}: {
  /** A known (older) rule is shown beside it, so the icon is already there. */
  besideRule: boolean;
  onRetry?: () => void;
}) {
  const reason = besideRule
    ? "The series' repeat didn't refresh. Retry"
    : "The series' repeat didn't load. Retry";
  return (
    <Button
      aria-label={reason}
      className={VALUE}
      onClick={onRetry}
      title={reason}
      variant="ghost"
    >
      Retry repeat
    </Button>
  );
}

/** How it repeats, which opens the repeat editor. */
function RepeatControl({
  allDay,
  disabled,
  loading,
  onRecurrenceChange,
  recurrenceRule,
  ruleLabel,
  seriesStart,
  seriesTimeZone,
  endFrom,
}: {
  allDay: boolean;
  disabled: boolean;
  /** The event's own day, for an end date's default and minimum. */
  endFrom: Temporal.PlainDate | null;
  /**
   * The occurrence's series rule hasn't loaded yet: it repeats, but how
   * isn't known, so it mustn't read as "doesn't repeat".
   */
  loading: boolean;
  onRecurrenceChange: (rule: string | null) => void;
  recurrenceRule: string | undefined;
  ruleLabel: string | null | undefined;
  seriesStart: Temporal.PlainDate | null;
  seriesTimeZone: string;
}) {
  const waiting = loading && !ruleLabel;
  const ruleText = waiting ? "Loading repeat…" : ruleLabel;
  const { end } = parseGoogleEventRecurrenceRule(recurrenceRule);
  const ends = repeatEnds(
    end.type === "count" ? end.count : null,
    end.type === "until" ? recurrenceEndDay(end.date, seriesTimeZone) : null
  );
  // While the series' rule isn't usable (it's being fetched again), an
  // open editor closes and its changes are dropped: one then would keep
  // the old rule.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (disabled) {
      setOpen(false);
    }
  }, [disabled]);
  return (
    <Popover onOpenChange={setOpen} open={open && !disabled}>
      <PopoverTrigger asChild>
        {/* Says how the event repeats, so the editor shows it's a series. */}
        <Button
          aria-label={
            waiting
              ? "Loading repeat…"
              : `Repeat: ${ruleText ?? "Never"} ${ends}`.trim()
          }
          // A long rule is cut short, not wider than the editor.
          className={cn(VALUE, "gap-1", !ruleLabel && "text-muted-foreground")}
          disabled={disabled}
          title={`${ruleText ?? "Repeat"} ${ends}`.trim()}
          variant="ghost"
        >
          <span className="truncate">{ruleText ?? "Repeat"}</span>
          {ends ? <span className="shrink-0">{ends}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className={REPEAT_PANEL}
        collisionPadding={8}
      >
        <RecurrenceEditor
          allDay={allDay}
          endFrom={
            endFrom ?? seriesStart ?? Temporal.Now.plainDateISO(seriesTimeZone)
          }
          onChange={(rule) => {
            if (!disabled) {
              onRecurrenceChange(rule);
            }
          }}
          recurrenceRule={recurrenceRule}
          start={seriesStart ?? Temporal.Now.plainDateISO(seriesTimeZone)}
          timeZone={seriesTimeZone}
        />
      </PopoverContent>
    </Popover>
  );
}

/** What the repeat row's live region says: why it waits, or that it failed. */
function repeatAnnouncement(
  waitReason: string | undefined,
  failed: boolean,
  ruleKnown: boolean
): string {
  if (waitReason) {
    return waitReason;
  }
  if (!failed) {
    return "";
  }
  return ruleKnown
    ? "The series' repeat didn't refresh"
    : "The series' repeat didn't load";
}

function EventRepeat({
  allDay,
  recurrenceLoading,
  recurrenceFailed,
  recurrenceWaitReason,
  onRetryRecurrence,
  recurrenceRule,
  seriesStart,
  seriesTimeZone,
  endFrom,
  onRecurrenceChange,
}: {
  allDay: boolean;
  /** The occurrence's pattern isn't usable yet (loading, or it failed). */
  recurrenceLoading: boolean;
  /** Loading the occurrence's pattern failed: offer to try again. */
  recurrenceFailed: boolean;
  /** Why the repeat waits (offline), for its tooltip. */
  recurrenceWaitReason?: string;
  onRetryRecurrence?: () => void;
  recurrenceRule: string | undefined;
  /**
   * The series' start day in its own zone, for the rule's words and the
   * editor's defaults.
   */
  seriesStart: Temporal.PlainDate | null;
  /** The series' zone (the app's for a new one), where its days count. */
  seriesTimeZone: string;
  /** The event's own day in the series' zone, for an end date's minimum. */
  endFrom: Temporal.PlainDate | null;
  onRecurrenceChange: (rule: string | null) => void;
}) {
  const ruleLabel = repeatRuleLabel(recurrenceRule, seriesStart);
  const waitShown = Boolean(recurrenceWaitReason) && !ruleLabel;
  const retryShown = !recurrenceWaitReason && recurrenceFailed;
  // What the live region says: why the repeat waits, or that it didn't
  // load. Filled after mount: a live region that mounts already filled
  // often isn't announced (an editor opened offline).
  const announcement = repeatAnnouncement(
    recurrenceWaitReason,
    retryShown,
    Boolean(ruleLabel)
  );
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    setAnnounced(announcement);
  }, [announcement]);
  return (
    <EditorRow icon={<Repeat />}>
      <div className="flex">
        {/* A known rule stays, dimmed, while it can't be used; with none
        known, the wait or the retry stands in for it. */}
        {waitShown || (retryShown && !ruleLabel) ? null : (
          <RepeatControl
            allDay={allDay}
            disabled={recurrenceLoading}
            endFrom={endFrom}
            loading={recurrenceLoading}
            onRecurrenceChange={onRecurrenceChange}
            recurrenceRule={recurrenceRule}
            ruleLabel={ruleLabel}
            seriesStart={seriesStart}
            seriesTimeZone={seriesTimeZone}
          />
        )}
        {/* Offline: why the repeat waits ("Offline", the full reason for
        screen readers), in a live region that stays mounted and fills
        after it mounts, so it's announced. A retry would only wait too.
        A failed load is announced there as well. */}
        <span
          className={
            recurrenceWaitReason
              ? "text-muted-foreground flex min-w-0 shrink-0 items-center gap-1.5 px-1.5 text-sm"
              : "sr-only"
          }
          role="status"
        >
          {recurrenceWaitReason ? <span aria-hidden>Offline</span> : null}
          <span className="sr-only">{announced}</span>
        </span>
        {retryShown ? (
          <RepeatRetryButton
            besideRule={Boolean(ruleLabel)}
            onRetry={onRetryRecurrence}
          />
        ) : null}
      </div>
    </EditorRow>
  );
}

/** Which calendar it's in. */
function EventCalendar({
  onValueChange,
  options,
  value,
}: {
  onValueChange: (value: string) => void;
  options: {
    accountId: string;
    calendarId: string;
    label: string;
    color?: string;
  }[];
  value: string;
}) {
  return (
    <Select onValueChange={onValueChange} value={value}>
      <SelectTrigger
        aria-label="Calendar"
        className={cn(
          VALUE,
          "hover:bg-accent dark:hover:bg-accent border-transparent bg-transparent dark:bg-transparent [&>svg]:hidden"
        )}
      >
        <SelectValue placeholder="Calendar" />
      </SelectTrigger>
      <SelectContent>
        {options.map((c) => (
          <SelectItem
            key={`${c.accountId}::${c.calendarId}`}
            value={`${c.accountId}::${c.calendarId}`}
          >
            <span className="flex items-center gap-2">
              {c.color ? (
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: c.color }}
                />
              ) : null}
              {c.label}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function EventLocationCombobox({
  location,
  suggestions,
  isSearching,
  mapsUrl,
  locationPopoverOpen,
  onOpenChange,
  onValueChange,
  onFocusInput,
}: {
  location: string;
  suggestions: Array<{
    description: string;
    placeId?: string;
    primary: string;
    secondary?: string;
  }>;
  isSearching: boolean;
  mapsUrl: string | null;
  locationPopoverOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onValueChange: (value: string, details: { reason: string }) => void;
  onFocusInput: () => void;
}) {
  const isPhone = useAtomValue(isPhoneAtom);
  return (
    <EditorRow icon={<MapPin />}>
      {/* Not Base UI's Combobox: it empties the box when nothing is picked. */}
      <Autocomplete
        onOpenChange={onOpenChange}
        onValueChange={onValueChange}
        open={locationPopoverOpen}
        openOnInputClick
        value={location}
      >
        <div className="flex">
          <ComboboxInput
            aria-label="Location"
            label="location"
            onFocus={onFocusInput}
            placeholder="Add location"
            showClear={Boolean(location)}
          />
          {mapsUrl ? (
            <Button
              asChild
              className="text-muted-foreground"
              size="icon"
              variant="ghost"
            >
              <a
                aria-label="Open in Google Maps"
                href={mapsUrl}
                rel="noreferrer"
                target="_blank"
                title="Open in Google Maps"
              >
                <ArrowUpRight />
              </a>
            </Button>
          ) : null}
        </div>
        {/* On a phone the keyboard leaves no room below the field. */}
        <ComboboxContent
          align="start"
          side={isPhone ? "top" : "bottom"}
          sideOffset={6}
        >
          {/* All its room but a pixel: with all of it, the list flips above the
              field when the places come in. */}
          <ComboboxList className="max-h-[min(--spacing(63),calc(var(--available-height)-1px))]">
            {suggestions.map((suggestion) => (
              <ComboboxItem
                key={suggestion.placeId ?? suggestion.description}
                value={suggestion.description}
              >
                <div className="flex flex-col">
                  <span className="text-foreground font-medium">
                    {suggestion.primary}
                  </span>
                  {suggestion.secondary ? (
                    <span className="text-muted-foreground">
                      {suggestion.secondary}
                    </span>
                  ) : null}
                </div>
              </ComboboxItem>
            ))}
            <ComboboxEmpty>
              {isSearching
                ? "Searching…"
                : `No places match “${location.trim()}”.`}
            </ComboboxEmpty>
          </ComboboxList>
        </ComboboxContent>
      </Autocomplete>
    </EditorRow>
  );
}

function resolveWatchedDefaults(
  watched: Partial<Omit<EventFormValues, "guests">>
) {
  return {
    allDay: watched.allDay ?? false,
    colorId: watched.colorId,
    description: watched.description ?? "",
    endDate: watched.endDate,
    endMoment: watched.endMoment,
    endTime: watched.endTime ?? "",
    location: watched.location ?? "",
    recurrence: watched.recurrence ?? [],
    selectedAccountId: watched.selectedAccountId ?? "",
    selectedCalendarId: watched.selectedCalendarId ?? "",
    startDate: watched.startDate,
    startMoment: watched.startMoment,
    startTime: watched.startTime ?? "",
    summary: watched.summary ?? "",
  };
}

/**
 * What a recurring save moves, as the scope dialog's line ("Retro → Mon,
 * Nov 9 · 4:00 – 4:45 PM"), when it changes the occurrence's times; the
 * same line a drop on the grid shows.
 */
function savedSubject(
  pendingSave: PendingSave | null,
  event: GoogleEvent | undefined,
  /** It moved to another day (rather than took a new time on its own). */
  moved: boolean,
  timeZone: string
): ScopeDialogSubject | undefined {
  const edited = pendingSave?.variables.event;
  if (!(edited && event)) {
    return;
  }
  const at = (time: GoogleEvent["start"] | undefined) =>
    time?.dateTime ? Date.parse(time.dateTime) : time?.date;
  if (
    at(edited.start) === at(event.start) &&
    at(edited.end) === at(event.end)
  ) {
    return;
  }
  return eventScopeSubject(edited, moved, timeZone);
}

/**
 * A locked, Gmail, or birthday event, shown as information rather than a
 * disabled form: why it can't be edited, then what people open it for (the
 * time, joining the call, the place on a map, the notes to copy).
 */
function ReadOnlyEventDetails({
  answer,
  guests,
  calendarColor,
  calendarLabel,
  description,
  event,
  location,
  mapsUrl,
  meetingLink,
  onClose,
  reason,
  recurrence,
  repeatDay,
  seriesTimeZone,
  start,
  summary,
}: {
  answer: ReactNode;
  guests: ReactNode;
  calendarColor: string | undefined;
  calendarLabel: string | undefined;
  description: string | undefined;
  event: GoogleEvent;
  location: string | undefined;
  mapsUrl: string | null;
  meetingLink: MeetingLink | null;
  onClose?: () => void;
  reason: string | null | undefined;
  /** The series' RRULEs (the event's own, or its master's). */
  recurrence: string[];
  /** The displayed start day, used for implicit repeat days. */
  repeatDay: Temporal.PlainDate | null;
  /** The series' zone, where its end day is counted. */
  seriesTimeZone: string;
  start: Date;
  summary: string | undefined;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const repeats = describeEventRecurrence({
    eventType: event.eventType,
    recurringEventId: event.recurringEventId,
    rules: recurrence,
    start: repeatDay ?? pickerDateToTemporal(start),
    timeZone: seriesTimeZone,
  });
  // Google keeps birthdays on the primary calendar; name what they are.
  const calendarName =
    event.eventType === "birthday" ? "Birthdays" : calendarLabel;
  const place = location?.trim();
  const notes = readEventNotes(description?.trim() ?? "");
  return (
    <div className="space-y-1">
      <EditorRow
        icon={
          <span
            className="size-4 rounded-full"
            style={{ backgroundColor: calendarColor ?? "currentColor" }}
          />
        }
      >
        <div className="flex gap-2">
          <p className={cn(TEXT, TITLE)}>{summary || "(No title)"}</p>
          {meetingLink ? <JoinButton {...meetingLink} /> : null}
        </div>
      </EditorRow>
      <EditorRow icon={<Clock />}>
        <p className={TEXT}>{eventWhen(event, timeZone)}</p>
        {repeats ? (
          <p className={cn(TEXT, "text-muted-foreground pt-0")}>{repeats}</p>
        ) : null}
      </EditorRow>
      {answer}
      {place ? (
        <EditorRow icon={<MapPin />}>
          <p className={TEXT}>
            {mapsUrl ? (
              <a
                className="underline-offset-2 hover:underline"
                href={mapsUrl}
                rel="noreferrer"
                target="_blank"
                title="Open in Google Maps"
              >
                {place}
              </a>
            ) : (
              place
            )}
          </p>
        </EditorRow>
      ) : null}
      {calendarName ? (
        <EditorRow icon={<CalendarIcon />}>
          <p className={TEXT}>{calendarName}</p>
        </EditorRow>
      ) : null}
      {guests}
      {notes.length > 0 ? (
        <EditorRow icon={<AlignLeft />}>
          <NotesText parts={notes} />
        </EditorRow>
      ) : null}
      {reason ? (
        <EditorRow icon={<Lock />}>
          <p className={cn(TEXT, "text-muted-foreground")}>{reason}</p>
        </EditorRow>
      ) : null}
      {onClose ? (
        <EditorLastRow>
          <Button onClick={onClose} type="button" variant="ghost">
            Close
          </Button>
        </EditorLastRow>
      ) : null}
    </div>
  );
}

/**
 * Moves the form's start, keeping the event's length (shared with iOS): a
 * 2–4 PM meeting moved to 3 PM ends at 5 PM, onto the next day past
 * midnight.
 */
function applyMovedStart(
  values: EventFormValues,
  setValue: UseFormSetValue<EventFormValues>,
  next: { date?: Temporal.PlainDate; time?: Temporal.PlainTime },
  timeZone: string
) {
  if (!values.startDate) {
    return;
  }
  const moved = moveEventFormStart(values, next, timeZone);
  const dirty = { shouldDirty: true };
  setValue("startDate", moved.startDate, dirty);
  setValue("endDate", moved.endDate, dirty);
  setValue("startTime", moved.startTime, dirty);
  setValue("endTime", moved.endTime, dirty);
  setValue("startMoment", moved.startMoment, dirty);
  setValue("endMoment", moved.endMoment, dirty);
}

/** Whether the form ends before it starts (Save stays off, with a reason). */
function endsBeforeStart(values: Partial<EventFormValues>): boolean {
  if (!(values.startDate && values.endDate)) {
    return false;
  }
  if (values.allDay || !values.startTime || !values.endTime) {
    return (
      Temporal.PlainDate.compare(
        pickerDateToTemporal(values.endDate),
        pickerDateToTemporal(values.startDate)
      ) < 0
    );
  }
  const payload = buildTemporalPayload(
    values as EventFormValues,
    (start, end) => ({ start, end })
  );
  const startInstant = payload?.startPayload.dateTime;
  const endInstant = payload?.endPayload.dateTime;
  return Boolean(
    startInstant &&
      endInstant &&
      Temporal.Instant.compare(
        Temporal.Instant.from(endInstant),
        Temporal.Instant.from(startInstant)
      ) < 0
  );
}

/** Its days and times, and under them "All day" and an end on another day. */
function EventTimes({
  allDay,
  endDay,
  endTime,
  isInvalid,
  onEndDay,
  onStartDay,
  onTime,
  onToggleAllDay,
  startDay,
  startTime,
}: {
  allDay: boolean;
  endDay: Temporal.PlainDate | null;
  endTime: string;
  /** It ends before it starts. */
  isInvalid: boolean;
  onEndDay: (day: Temporal.PlainDate) => void;
  onStartDay: (day: Temporal.PlainDate) => void;
  onTime: (field: "startTime" | "endTime", value: string) => void;
  onToggleAllDay: () => void;
  startDay: Temporal.PlainDate | null;
  startTime: string;
}) {
  const endsLater = Boolean(startDay && endDay && !startDay.equals(endDay));
  const endDayPicker = (
    <DatePicker
      // From 10 PM to 2 AM, it can't end on the day it starts.
      from={startDay?.add({ days: endTime < startTime ? 1 : 0 })}
      // It keeps its picker, and the focus that comes back to it, as it
      // changes lines.
      key="endDay"
      label="End date"
      onPick={onEndDay}
      value={endsLater ? endDay : null}
    />
  );
  return (
    <EditorRow icon={<Clock />}>
      <div className="flex flex-wrap items-center">
        <DatePicker label="Start date" onPick={onStartDay} value={startDay} />
        {allDay ? null : (
          <TimePicker
            label="Start time"
            onChange={(time) => onTime("startTime", time)}
            value={startTime}
          />
        )}
        {allDay && !endsLater ? null : (
          <span className="text-muted-foreground">–</span>
        )}
        {/* On a phone the end has the second line, beside "All day", so that
            the sheet is as high as with one day. */}
        {endsLater ? <div className="phone:block hidden basis-full" /> : null}
        {endsLater ? endDayPicker : null}
        {allDay ? null : (
          <TimePicker
            after={startTime}
            id="event-end-time"
            label="End time"
            onChange={(time) => onTime("endTime", time)}
            value={endTime}
          />
        )}
        <div className={cn("basis-full", endsLater && "phone:hidden")} />
        <Button
          aria-checked={allDay}
          className={cn(VALUE, !allDay && "text-muted-foreground")}
          onClick={onToggleAllDay}
          role="switch"
          type="button"
          variant="ghost"
        >
          {allDay ? <SquareCheck /> : <Square />}
          All day
        </Button>
        {endsLater ? null : endDayPicker}
        {/* In a line that has room, or Save would move from under the press
            that shows it. */}
        {isInvalid ? (
          <p className="text-destructive px-1.5 text-xs">
            Ends before it starts.
          </p>
        ) : null}
      </div>
    </EditorRow>
  );
}

export function EventEditForm({
  event,
  accountId,
  calendarId,
  start,
  end,
  mode,
  closeSaveRequestRef,
  hasChangesRef,
  isSaving = false,
  onAnswer,
  onSave,
  onCancel,
  onDelete,
  open,
  dialogOver = false,
  readOnly = false,
  readOnlyReason,
  createInteropRef,
}: {
  event?: GoogleEvent;
  accountId: string;
  calendarId: string;
  start: Date;
  end: Date;
  mode: "create" | "edit";
  closeSaveRequestRef: React.Ref<() => CloseSaveRequest>;
  hasChangesRef: React.Ref<() => boolean>;
  /** A save is running: the fields are read-only and Save says "Saving…". */
  isSaving?: boolean;
  /** Answers an invitation at once. */
  onAnswer?: (answer: EventAnswer) => void;
  /** Trigger the save flow (builds close-save request and processes it). */
  onSave: () => void;
  /** Close without saving. When provided, the form shows its own Save/Cancel buttons. */
  onCancel?: () => void;
  onDelete: () => void;
  open: boolean;
  /** A dialog is open over the editor, which then takes no shortcuts. */
  dialogOver?: boolean;
  readOnly?: boolean;
  readOnlyReason?: string | null;
  createInteropRef?: React.Ref<CalendarCreateFormInterop>;
}) {
  useKeepGridLayout();
  const isCreateMode = mode === "create";
  // Delete hotkey - only active when popover is open in edit mode, skips text inputs
  // Uses "backspace" for Mac compatibility (Mac's delete key = backspace)
  useHotkeys(
    "backspace, delete",
    (e) => {
      const target = e.target as HTMLElement;
      const tagName = target.tagName.toLowerCase();
      if (tagName === "input" || tagName === "textarea") {
        return;
      }
      e.preventDefault();
      onDelete();
    },
    // Not behind a dialog over the editor (the scope or delete question).
    { enabled: open && !isCreateMode && !readOnly && !dialogOver },
    [dialogOver, onDelete, open, isCreateMode, readOnly]
  );
  // Closing the popover alone discards edits; the wrapper owns saves and dialogs.
  const hasUserEditedRef = useRef(false);
  /** The user used the Repeat control; only then is the repeat saved. */
  const recurrenceEditedRef = useRef(false);
  // Days in the zone the app shows (and saves) times in.
  const timeZone = useAtomValue(timezoneAtom);

  const masterQuery = useRecurringEventMaster({
    accountId,
    calendarId,
    enabled: open,
    event: event ?? (null as GoogleEvent | null),
  });
  // Use the event zone for displaying the repeat end date.
  const seriesTimeZone = event?.start.timeZone ?? timeZone;

  const isAllDay = Boolean(event?.start?.date);
  // All-day dates go to the pickers as local dates. (new Date("2026-11-12")
  // is UTC midnight, which is the day before west of UTC, and saving would
  // then move the event a day earlier.)
  const initialStartDate = useMemo(() => {
    if (event?.start?.date) {
      return temporalToPickerDate(Temporal.PlainDate.from(event.start.date));
    }
    return start;
  }, [event?.start?.date, start]);

  const initialEndDate = useMemo(() => {
    if (isAllDay && event?.end?.date) {
      // Google all-day events use exclusive end date, subtract 1 day for display
      return temporalToPickerDate(
        Temporal.PlainDate.from(event.end.date).subtract({ days: 1 })
      );
    }
    return end;
  }, [end, event?.end?.date, isAllDay]);

  const recurrenceSource = useMemo(
    () =>
      event ? savedSeriesRecurrence(event, masterQuery.data?.recurrence) : [],
    [event, masterQuery.data?.recurrence]
  );

  const initialValues = useMemo<EventFormValues>(
    () => ({
      allDay: isAllDay,
      colorId: event?.colorId ?? undefined,
      description: event?.description ?? "",
      endDate: initialEndDate ?? null,
      endMoment: isAllDay
        ? undefined
        : Temporal.Instant.fromEpochMilliseconds(initialEndDate.getTime())
            .toZonedDateTimeISO(Temporal.Now.timeZoneId())
            .toString(),
      endTime: isAllDay ? "" : formatTimeString(initialEndDate),
      guests: NO_GUEST_EDIT,
      location: event?.location ?? "",
      recurrence: recurrenceSource,
      selectedAccountId: accountId,
      selectedCalendarId: calendarId,
      startDate: initialStartDate ?? null,
      startMoment: isAllDay
        ? undefined
        : Temporal.Instant.fromEpochMilliseconds(initialStartDate.getTime())
            .toZonedDateTimeISO(Temporal.Now.timeZoneId())
            .toString(),
      startTime: isAllDay ? "" : formatTimeString(initialStartDate),
      summary: event?.summary ?? "",
    }),
    [
      accountId,
      calendarId,
      event?.colorId,
      event?.description,
      event?.location,
      event?.summary,
      recurrenceSource,
      initialEndDate,
      initialStartDate,
      isAllDay,
    ]
  );

  const { control, setValue, getValues } = useForm<EventFormValues>({
    defaultValues: initialValues,
  });
  const { isDirty } = useFormState({ control });
  const {
    edit: editTitleTimes,
    fromTaskTab: titleTimesFromTaskTab,
    readTitle,
    rebase: rebaseTitleTimes,
    savedTitle,
    settle: settleTitle,
  } = useEventTitleReading({
    base: initialValues,
    getValues,
    isWanted: isCreateMode,
    setValue,
    summary: useWatch({ control, name: "summary" }),
  });
  /** A change to the times by hand, which the title then leaves alone. */
  const editWhen = (change: () => void) => {
    hasUserEditedRef.current = true;
    editTitleTimes(change);
  };
  // A move or resize while the editor is open updates its times, keeping
  // any other unsaved edits, so Save can't write the old times back.
  const scheduleKey = `${initialStartDate?.getTime()}|${initialEndDate?.getTime()}`;
  const lastScheduleKeyRef = useRef(scheduleKey);
  useEffect(() => {
    if (scheduleKey === lastScheduleKeyRef.current) {
      return;
    }
    lastScheduleKeyRef.current = scheduleKey;
    rebaseTitleTimes(initialValues);
    setValue("startDate", initialValues.startDate);
    setValue("startTime", initialValues.startTime);
    setValue("endDate", initialValues.endDate);
    setValue("endTime", initialValues.endTime);
    setValue("startMoment", initialValues.startMoment);
    setValue("endMoment", initialValues.endMoment);
  }, [initialValues, scheduleKey, setValue, rebaseTitleTimes]);
  // An occurrence's pattern lives on its master, which may load after the
  // editor opened: show it then, unless the user has already changed it.
  // (Before the paint, or it reads as "doesn't repeat" for a frame.)
  useLayoutEffect(() => {
    if (!recurrenceEditedRef.current) {
      setValue("recurrence", recurrenceSource);
    }
  }, [recurrenceSource, setValue]);
  const [pendingConference, setPendingConference] = useState<
    GoogleEvent["conferenceData"] | null
  >(null);
  const pendingConferenceRef = useRef<GoogleEvent["conferenceData"] | null>(
    null
  );
  const [locationOpen, setLocationOpen] = useState(false);

  const rawWatched = useWatch({ control });
  const watchedValues = resolveWatchedDefaults(rawWatched);
  const locationQuery = watchedValues.location.trim();
  const locationSearch = useLocationSearch(locationQuery);
  const locationSuggestions = locationSearch.data ?? [];
  const isLocationSearching = locationSearch.isFetching;

  const meetingSource = useMemo(
    () => ({
      ...(event ?? {}),
      // Use pendingConference state (not ref) to ensure memo recomputes on changes
      conferenceData: pendingConference ?? event?.conferenceData,
      description: watchedValues.description,
      location: watchedValues.location,
    }),
    [
      event,
      pendingConference,
      watchedValues.description,
      watchedValues.location,
    ]
  );
  const meetingLink = useMemo(
    () => extractMeetingLink(meetingSource),
    [meetingSource]
  );
  const isConferencePending = Boolean(
    (pendingConferenceRef.current ?? pendingConference)?.createRequest
  );
  const canCreateMeeting = !(meetingLink || isConferencePending);
  const mapsUrl = locationQuery ? getMapsSearchUrl(locationQuery) : null;
  // Closed while a save runs: its suggestions render outside the fieldset.
  const locationPopoverOpen =
    locationOpen && !isSaving && locationQuery.length >= 2;

  const effectiveAccountId = watchedValues.selectedAccountId ?? accountId;
  const effectiveCalendarId = watchedValues.selectedCalendarId ?? calendarId;

  const paletteForAccount = useAtomValue(
    normalizedGoogleColorsAtomFamily(effectiveAccountId)
  );
  const calendars = useAtomValue(googleCalendarsDataAtom);

  // Writable calendar options for the calendar picker (both modes).
  // In edit mode, only same-account calendars (cross-account moves not supported).
  const calendarPickerOptions = useMemo(
    () =>
      calendars.reduce<
        Array<{
          accountId: string;
          calendarId: string;
          label: string;
          color: string | undefined;
        }>
      >((acc, c) => {
        if (
          canWriteCalendar(c.calendar.accessRole) &&
          (isCreateMode || c.accountId === accountId)
        ) {
          acc.push({
            accountId: c.accountId,
            calendarId: c.calendar.id,
            color: pastelizeColor(c.calendar.backgroundColor),
            label: c.calendar.summary ?? "Calendar",
          });
        }
        return acc;
      }, []),
    [accountId, calendars, isCreateMode]
  );

  const calendar = calendars.find(
    (c) =>
      c.accountId === effectiveAccountId &&
      c.calendar.id === effectiveCalendarId
  );
  const calendarFallbackColor = pastelizeColor(
    calendar?.calendar.backgroundColor
  );

  const colorEntries = useMemo(
    () =>
      paletteForAccount?.event ? Object.entries(paletteForAccount.event) : [],
    [paletteForAccount]
  );

  // Prevent end from preceding start when the user toggles dates out of order.
  const clampToStartIfNeeded = useCallback(
    (nextStart: Date | null, nextEnd: Date | null) => {
      if (!(nextStart && nextEnd)) {
        return { end: nextEnd, start: nextStart };
      }
      if (nextEnd < nextStart) {
        return { end: nextStart, start: nextStart };
      }
      return { end: nextEnd, start: nextStart };
    },
    []
  );

  const moveStart = (next: {
    date?: Temporal.PlainDate;
    time?: Temporal.PlainTime;
  }) => {
    editWhen(() => applyMovedStart(getValues(), setValue, next, timeZone));
  };

  const handleTimeChange = (field: "startTime" | "endTime", value: string) => {
    if (!value) {
      editWhen(() => setValue(field, "", { shouldDirty: true }));
      return;
    }
    const [hours, minutes] = value.split(":").map(Number);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
      return;
    }

    if (field === "startTime" && getValues("startDate")) {
      moveStart({ time: new Temporal.PlainTime(hours, minutes) });
      return;
    }
    editWhen(() =>
      setValue(
        field,
        `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
        { shouldDirty: true }
      )
    );
  };

  const handleLocationChange = useCallback(
    (value: string, { reason }: { reason: string }) => {
      // Base UI empties the box on Escape. Here Escape leaves the editor.
      if (reason === "escape-key") {
        return;
      }
      hasUserEditedRef.current = true;
      setValue("location", value, { shouldDirty: true });
      setLocationOpen(reason === "input-change" && value.trim().length >= 2);
    },
    [setValue]
  );

  const handleLocationOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setLocationOpen(false);
        return;
      }
      if (locationQuery.length >= 2) {
        setLocationOpen(true);
      }
    },
    [locationQuery.length]
  );

  const handleCreateMeeting = useCallback(() => {
    if (!canCreateMeeting) {
      return;
    }
    hasUserEditedRef.current = true;
    const nextConference = buildGoogleMeetConferenceData();
    pendingConferenceRef.current = nextConference;
    setPendingConference(nextConference);
    if (!isCreateMode) {
      onSave();
    }
  }, [canCreateMeeting, isCreateMode, onSave]);

  const buildCloseSaveRequest = useCallback(
    (values: EventFormValues): CloseSaveRequest => {
      // Every save path (Save, Cmd+Enter, Add Meet, the create popover)
      // comes through here, so none can write an end before the start.
      if (endsBeforeStart(values) || values.guests.text) {
        return { type: "invalid" };
      }
      const resolvedConference =
        pendingConferenceRef.current ?? pendingConference;
      if (isCreateMode) {
        return buildCreatePayload(
          { ...values, summary: savedTitle(values.summary) },
          clampToStartIfNeeded,
          resolvedConference,
          calendar?.calendar.timeZone
        );
      }
      return buildEditPayload(values, {
        accountId,
        calendarId,
        calendarTimeZone: calendar?.calendar.timeZone,
        clampToStartIfNeeded,
        conferenceData: resolvedConference ?? event?.conferenceData,
        event,
        hasEdits: hasUserEditedRef.current,
        masterRecurrence: masterQuery.data?.recurrence,
        recurrenceEdited: recurrenceEditedRef.current,
        timeZone,
      });
    },
    [
      timeZone,
      accountId,
      calendarId,
      clampToStartIfNeeded,
      event,
      isCreateMode,
      calendar?.calendar.timeZone,
      masterQuery.data,
      pendingConference,
      savedTitle,
    ]
  );

  useImperativeHandle(
    closeSaveRequestRef,
    () => () => {
      const values = getValues();
      // An address still in the field counts, as it reads there.
      const guests = enterGuests(
        values.guests,
        values.guests.text,
        event?.attendees
      );
      return buildCloseSaveRequest({ ...values, guests });
    },
    [buildCloseSaveRequest, event?.attendees, getValues]
  );

  // Against what the form opened with, so an edit put back is no change.
  // (Save counts any edit.)
  useImperativeHandle(
    hasChangesRef,
    () => () =>
      getValues("selectedCalendarId") !== calendarId ||
      pendingConference !== null ||
      (hasUserEditedRef.current && eventFormChanged(initialValues, getValues()))
  );

  // The times handed to the Task tab: a reading that lands while it's open
  // isn't what the Task tab hands back.
  const handedToTaskRef = useRef<EventFormValues | null>(null);
  const applySharedFields = useCallback(
    (fields: CalendarCreateSharedFields) => {
      const nextStartDate = fields.startDate ?? null;
      const nextStartTime = fields.startTime;
      const nextEnd = buildSharedEndFields(
        nextStartDate,
        nextStartTime,
        fields.durationMinutes
      );

      const shown = handedToTaskRef.current ?? getValues();
      hasUserEditedRef.current = true;
      pendingConferenceRef.current = null;
      setPendingConference(null);
      setValue("summary", fields.title, { shouldDirty: true });
      setValue("description", fields.description, { shouldDirty: true });
      setValue("startDate", nextStartDate, { shouldDirty: true });
      setValue("endDate", nextEnd.endDate, { shouldDirty: true });
      setValue("startTime", nextStartTime, { shouldDirty: true });
      setValue("endTime", nextEnd.endTime, { shouldDirty: true });
      setValue("allDay", false, { shouldDirty: true });
      setValue("startMoment", undefined, { shouldDirty: true });
      setValue("endMoment", undefined, { shouldDirty: true });
      setValue("location", "", { shouldDirty: true });
      setValue("colorId", undefined, { shouldDirty: true });
      setValue("recurrence", [], { shouldDirty: true });
      titleTimesFromTaskTab(shown, getValues());
    },
    [getValues, setValue, titleTimesFromTaskTab]
  );

  const getSharedFields = useCallback(() => {
    handedToTaskRef.current = getValues();
    return getSharedFieldsFromEventValues(handedToTaskRef.current);
  }, [getValues]);

  useImperativeHandle(createInteropRef, () => ({
    applySharedFields,
    getSharedFields,
    settle: settleTitle,
  }));

  const repeatStart = buildTemporalPayload(
    getValues(),
    clampToStartIfNeeded
  )?.startPayload;
  const formStartDay = eventStartDay(repeatStart, seriesTimeZone);
  const startTimeValue = watchedValues.allDay ? "" : watchedValues.startTime;
  const endTimeValue = watchedValues.allDay ? "" : watchedValues.endTime;
  const pickedStart = watchedValues.startDate
    ? pickerDateToTemporal(watchedValues.startDate)
    : null;
  const pickedEnd = watchedValues.endDate
    ? pickerDateToTemporal(watchedValues.endDate)
    : null;
  const recurrenceRule = getPrimaryRecurrenceRule(watchedValues.recurrence);
  // Any editable event can repeat, a one-off one included. While an
  // occurrence's pattern loads, the control waits: a change made before it
  // arrives would be compared against nothing.
  const recurrenceLoading = masterQuery.ruleUnavailable;
  // Not offered an empty Repeat or Meet: the meeting is someone else's.
  const isGuest = event !== undefined && isInvitation(event);

  const source = calendars.find(
    (c) => c.accountId === accountId && c.calendar.id === calendarId
  );
  const ownCalendar = source?.calendar.accessRole === "owner";
  const answer = (
    <InvitationAnswer
      event={event}
      isChanged={isDirty}
      onAnswer={onAnswer}
      ownCalendar={ownCalendar}
    />
  );
  // Google's HTML stays in the form until somebody edits the notes: read as
  // text and saved, they'd lose their bold words and lists. (As the form
  // opened with it: newer notes from Google don't change an open form.)
  const [savedDescription] = useState(event?.description ?? "");
  const savedNotes = readEventNotes(savedDescription);
  if (readOnly && event) {
    return (
      <ReadOnlyEventDetails
        answer={answer}
        calendarColor={source?.calendar.backgroundColor ?? undefined}
        calendarLabel={source?.calendar.summary}
        description={watchedValues.description}
        event={event}
        guests={
          <EventGuests
            edit={NO_GUEST_EDIT}
            event={event}
            ownCalendar={ownCalendar}
          />
        }
        location={watchedValues.location}
        mapsUrl={mapsUrl}
        meetingLink={meetingLink}
        onClose={onCancel}
        reason={readOnlyReason}
        recurrence={recurrenceSource}
        repeatDay={formStartDay}
        seriesTimeZone={seriesTimeZone}
        start={start}
        summary={watchedValues.summary}
      />
    );
  }

  return (
    <div className="space-y-1">
      <EditorRow
        icon={
          <EventColorButton
            calendarColor={calendarFallbackColor}
            colorEntries={colorEntries}
            onSelectColor={(colorKey) => {
              hasUserEditedRef.current = true;
              setValue("colorId", colorKey, { shouldDirty: true });
            }}
            selectedColorId={watchedValues.colorId}
          />
        }
      >
        <div className="flex gap-2">
          <EventTitle
            isCreateMode={isCreateMode}
            onSave={onSave}
            onSummaryChange={(value) => {
              hasUserEditedRef.current = true;
              setValue("summary", value, { shouldDirty: true });
            }}
            readTitle={readTitle}
            summary={watchedValues.summary}
          />
          {meetingLink ? <JoinButton {...meetingLink} /> : null}
        </div>
      </EditorRow>
      <EventTimes
        allDay={watchedValues.allDay}
        endDay={pickedEnd}
        endTime={endTimeValue}
        isInvalid={endsBeforeStart(watchedValues)}
        onEndDay={(date) => {
          if (
            pickedStart &&
            pickedEnd &&
            Temporal.PlainDate.compare(date, pickedStart) < 0
          ) {
            // An end before the start takes the start along.
            moveStart({ date: pickedStart.add(pickedEnd.until(date)) });
            return;
          }
          editWhen(() =>
            setValue("endDate", temporalToPickerDate(date), {
              shouldDirty: true,
            })
          );
        }}
        onStartDay={(date) => {
          if (getValues("startDate")) {
            moveStart({ date });
            return;
          }
          const clamped = clampToStartIfNeeded(
            temporalToPickerDate(date),
            watchedValues.endDate ?? null
          );
          editWhen(() => {
            setValue("startDate", clamped.start, { shouldDirty: true });
            setValue("endDate", clamped.end, { shouldDirty: true });
          });
        }}
        onTime={handleTimeChange}
        onToggleAllDay={() =>
          editWhen(() =>
            setValue("allDay", !watchedValues.allDay, { shouldDirty: true })
          )
        }
        startDay={pickedStart}
        startTime={startTimeValue}
      />
      {answer}
      {/* By the saved repeat: a guest who picks "Never" can pick another. */}
      {isGuest && !recurrenceLoading && recurrenceSource.length === 0 ? null : (
        <EventRepeat
          allDay={watchedValues.allDay}
          endFrom={formStartDay}
          onRecurrenceChange={(rule) => {
            recurrenceEditedRef.current = true;
            // Keep recurrence lines the repeat editor does not edit.
            editWhen(() =>
              setValue(
                "recurrence",
                setPrimaryRecurrenceRule(getValues("recurrence"), rule),
                { shouldDirty: true }
              )
            );
          }}
          onRetryRecurrence={masterQuery.retry}
          recurrenceFailed={masterQuery.ruleFailed}
          recurrenceLoading={recurrenceLoading}
          recurrenceRule={recurrenceRule}
          recurrenceWaitReason={
            masterQuery.rulePaused
              ? "Repeat loads when you're online"
              : undefined
          }
          seriesStart={formStartDay}
          seriesTimeZone={seriesTimeZone}
        />
      )}
      <EventLocationCombobox
        isSearching={isLocationSearching}
        location={watchedValues.location}
        locationPopoverOpen={locationPopoverOpen}
        mapsUrl={mapsUrl}
        onFocusInput={() => {
          if (locationQuery.length >= 2) {
            setLocationOpen(true);
          }
        }}
        onOpenChange={handleLocationOpenChange}
        onValueChange={handleLocationChange}
        suggestions={locationSuggestions}
      />
      {meetingLink || isGuest ? null : (
        <EditorRow icon={<Video />}>
          {isConferencePending ? (
            <p className={cn(TEXT, "text-muted-foreground")}>
              Google Meet will be created when you save
            </p>
          ) : (
            <Button
              className={cn(VALUE, "text-muted-foreground")}
              onClick={handleCreateMeeting}
              type="button"
              variant="ghost"
            >
              Add Google Meet
            </Button>
          )}
        </EditorRow>
      )}
      <EditorRow icon={<CalendarIcon />}>
        <EventCalendar
          onValueChange={(val) => {
            const opt = calendarPickerOptions.find(
              (c) => `${c.accountId}::${c.calendarId}` === val
            );
            if (opt) {
              setValue("selectedAccountId", opt.accountId, {
                shouldDirty: true,
              });
              setValue("selectedCalendarId", opt.calendarId, {
                shouldDirty: true,
              });
            }
          }}
          options={calendarPickerOptions}
          value={`${effectiveAccountId}::${effectiveCalendarId}`}
        />
      </EditorRow>
      <Controller
        control={control}
        name="guests"
        render={({ field }) => (
          <EventGuests
            edit={field.value}
            event={event}
            onEdit={(edit) => {
              hasUserEditedRef.current = true;
              field.onChange(edit);
            }}
            ownCalendar={ownCalendar}
          />
        )}
      />
      <EditorRow icon={<AlignLeft />}>
        <NotesField
          onChange={(notes) => {
            hasUserEditedRef.current = true;
            setValue(
              "description",
              notes === notesText(savedNotes) ? savedDescription : notes,
              { shouldDirty: true }
            );
          }}
          parts={savedNotes}
          value={
            watchedValues.description === savedDescription
              ? notesText(savedNotes)
              : watchedValues.description
          }
        />
      </EditorRow>
      {onCancel ? (
        <EditorActions
          onCancel={onCancel}
          onSave={onSave}
          saveDisabled={endsBeforeStart(watchedValues)}
          saveLabel={isSaving ? "Saving…" : "Save"}
        >
          {isCreateMode ? null : (
            <EditorDeleteButton aria-label="Delete event" onClick={onDelete} />
          )}
        </EditorActions>
      ) : null}
    </div>
  );
}
