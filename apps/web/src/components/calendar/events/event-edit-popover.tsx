import type { CreateEventInput } from "@kompose/api/routers/google-cal/contract";
import { pastelizeColor } from "@kompose/google-cal/colors";
import {
  eventPeople,
  guestAnswer,
  invitationAnswer,
  isOthersMeeting,
} from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { MeetingLink } from "@kompose/google-cal/meeting";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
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
  DEFAULT_OCCURRENCES,
  GOOGLE_EVENT_WEEKDAYS,
  getPrimaryRecurrenceRule,
  isRecurringGoogleEvent,
  MAX_OCCURRENCES,
  MAX_REPEAT_INTERVAL,
  parseGoogleEventRecurrenceRule,
  pickRecurrenceFrequency,
  recurrenceEndDay,
  recurrenceUntilValue,
  repeatChanged,
  setPrimaryRecurrenceRule,
  untilDefaultDay,
  WORKWEEK,
  weeklySelection,
} from "@kompose/state/google-event-recurrence";
import {
  eventStartDay,
  withEditedTime,
} from "@kompose/state/google-event-times";
import { SAVE_FAILURE_MESSAGE } from "@kompose/state/held-save";
import type { UpdateGoogleEventInput } from "@kompose/state/hooks/use-google-event-mutations";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useLocationSearch } from "@kompose/state/hooks/use-location-search";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { getMapsSearchUrl } from "@kompose/state/locations";
import { buildGoogleMeetConferenceData } from "@kompose/state/meeting";
import { recurrenceIntervalUnit } from "@kompose/state/recurrence-interval";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  chosenScope,
  eventSaveDescription,
  eventSaveDisabledScopes,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
} from "@kompose/state/recurrence-scope-options";
import { savedSeriesRecurrence } from "@kompose/state/series-edit";
import { useAtom, useAtomValue } from "jotai";
import {
  CalendarIcon,
  Check,
  Lock,
  MapPin,
  Palette,
  Repeat,
  Trash2,
  Video,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useTransition,
} from "react";
import type { UseFormSetValue } from "react-hook-form";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import type { ScopeDialogSubject } from "@/components/recurrence-scope-dialog";
import { RecurrenceScopeDialog } from "@/components/recurrence-scope-dialog";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { TimePicker } from "@/components/ui/time-picker";
import { useEditorPlace } from "@/hooks/use-editor-place";
import { returnFocus } from "@/lib/popover-trigger";
import {
  formatPlainDate,
  formatTimeString,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";
import type {
  CalendarCreateFormInterop,
  CalendarCreateSharedFields,
} from "../event-creation/create-form-shared";
import { useShowNewItem } from "../event-creation/create-form-shared";
import { BlockMenuTrigger } from "./block-menu-trigger";
import type { EventFormValues } from "./event-edit-utils";
import {
  buildTemporalPayload,
  endDateFor,
  eventForScope,
  eventScopeSubject,
  eventWhen,
  formBlockedReason,
  moveEventFormStart,
  saveFacts,
} from "./event-edit-utils";
import { recurringDeleteAtom } from "./recurring-delete-dialog";
import { useEventTitleReading } from "./use-event-title-reading";

interface EventEditPopoverProps {
  accountId: string;
  calendarId: string;
  children: ReactElement;
  end: Date;
  event: GoogleEvent;
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
  readOnlyReason: string | null;
  start: Date;
}

type NoSave =
  | { type: "none" }
  /** The form can't be saved as is. Stay open and show why. */
  | { type: "invalid" };

export type CreateRequest =
  | NoSave
  | {
      type: "create";
      payload: CreateEventInput;
    };

type EditRequest =
  | NoSave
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
  const startDate = values.startDate ?? values.endDate;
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

/**
 * A whole number typed freely: the draft can be empty or half-typed while
 * the field has focus; only a valid number is passed on, and leaving the
 * field shows the last one.
 */
function CountField({
  label,
  max,
  onValue,
  value,
}: {
  label: string;
  max: number;
  onValue: (value: number) => void;
  value: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Input
      aria-label={label}
      className="h-8 w-14 px-2 text-center text-xs"
      inputMode="numeric"
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        const next = e.target.value.replace(NON_DIGITS, "");
        setDraft(next);
        const parsed = Number.parseInt(next, 10);
        if (parsed >= 1 && parsed <= max) {
          onValue(parsed);
        }
      }}
      value={draft ?? String(value)}
    />
  );
}

const NON_DIGITS = /\D/gu;

function RecurrenceEditor({
  allDay,
  recurrenceRule,
  onChange,
  start,
  timeZone,
}: {
  /** An all-day series ends on a date; a timed one after that day. */
  allDay: boolean;
  recurrenceRule?: string;
  onChange: (rule: string | null) => void;
  /**
   * The occurrence's day sets the repeat defaults and earliest end.
   * The series' first day can be years earlier.
   */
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
      <div className="flex items-start gap-2 text-xs">
        <Repeat className="text-muted-foreground mt-px size-3.5 shrink-0" />
        <span className={summary ? "" : "text-muted-foreground"}>
          {summary ?? "Doesn't repeat"}
        </span>
      </div>

      <div className="flex items-center gap-2 text-xs">
        <Select
          onValueChange={(v) =>
            emit(pickRecurrenceFrequency(pattern, v as Frequency))
          }
          value={pattern.freq}
        >
          <SelectTrigger aria-label="Repeat" className="h-8 w-[110px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {pattern.freq === "custom" ? (
              <SelectItem disabled value="custom">
                Custom
              </SelectItem>
            ) : null}
            <SelectItem value="none">None</SelectItem>
            <SelectItem value="DAILY">Daily</SelectItem>
            <SelectItem value="WEEKLY">Weekly</SelectItem>
            <SelectItem value="MONTHLY">Monthly</SelectItem>
            <SelectItem value="YEARLY">Yearly</SelectItem>
          </SelectContent>
        </Select>
        {pattern.freq === "none" || pattern.freq === "custom" ? null : (
          <>
            <span className="text-muted-foreground">every</span>
            <CountField
              label="Repeat every"
              max={MAX_REPEAT_INTERVAL}
              onValue={(interval) => emit({ ...pattern, interval })}
              value={pattern.interval}
            />
            <span className="text-muted-foreground">
              {recurrenceIntervalUnit(pattern.freq, pattern.interval)}
            </span>
          </>
        )}
      </div>

      <RepeatDays
        emit={emit}
        pattern={pattern}
        rule={recurrenceRule}
        start={start}
      />
      {pattern.freq === "none" || pattern.freq === "custom" ? null : (
        <RepeatEnds
          allDay={allDay}
          emit={emit}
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

function RepeatDays({
  emit,
  pattern,
  rule,
  start,
}: RepeatPartProps & { rule: string | undefined }) {
  const { days, toggle } = weeklySelection(pattern.byDay, start);
  return (
    <>
      {pattern.freq === "WEEKLY" && (
        <div className="space-y-2">
          <span className="text-muted-foreground text-xs">On days</span>
          <div className="flex flex-wrap gap-1">
            {GOOGLE_EVENT_WEEKDAYS.map((day) => {
              const active = days.includes(day.value);
              return (
                <Button
                  aria-label={day.label}
                  aria-pressed={active}
                  className={cn(
                    "size-8 rounded-full p-0 text-xs",
                    active &&
                      "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                  )}
                  key={day.value}
                  onClick={() => emit({ ...pattern, byDay: toggle(day.value) })}
                  size="icon"
                  type="button"
                  variant={active ? "default" : "outline"}
                >
                  {day.label.slice(0, 2)}
                </Button>
              );
            })}
            {/* Every weekday in one click, as Google Calendar offers. */}
            <Button
              className="ml-auto h-8 rounded-full px-2.5 text-xs"
              onClick={() => emit({ ...pattern, byDay: WORKWEEK })}
              type="button"
              variant="outline"
            >
              Mon–Fri
            </Button>
          </div>
        </div>
      )}

      {pattern.freq === "MONTHLY" && (
        <div className="space-y-2">
          <span className="text-muted-foreground text-xs">On</span>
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

function RepeatEnds({
  allDay,
  emit,
  start,
  pattern,
  timeZone,
}: RepeatPartProps & {
  allDay: boolean;
  timeZone: string;
}) {
  const [untilOpen, setUntilOpen] = useState(false);
  const untilDay =
    pattern.end.type === "until"
      ? recurrenceEndDay(pattern.end.date, timeZone)
      : null;
  const untilDate = untilDay ? temporalToPickerDate(untilDay) : undefined;
  return (
    <div className="space-y-2">
      <span className="text-muted-foreground text-xs">Ends</span>
      {/* Same order as on the phone. */}
      <div className="grid grid-cols-3 gap-1.5">
        {RECURRENCE_ENDS.map((option) => (
          <Button
            aria-pressed={pattern.end.type === option.value}
            className="h-8 text-xs"
            key={option.value}
            onClick={() => {
              if (option.value === pattern.end.type) {
                setUntilOpen(option.value === "until");
                return;
              }
              if (option.value === "none") {
                emit({ ...pattern, end: { type: "none" } });
              } else if (option.value === "until") {
                // Three months on, opened to change at once.
                emit({
                  ...pattern,
                  end: {
                    date: recurrenceUntilValue(
                      untilDefaultDay(start, timeZone),
                      allDay,
                      timeZone
                    ),
                    type: "until",
                  },
                });
                setUntilOpen(true);
              } else {
                emit({
                  ...pattern,
                  end: { count: DEFAULT_OCCURRENCES, type: "count" },
                });
              }
            }}
            size="sm"
            type="button"
            variant={pattern.end.type === option.value ? "default" : "outline"}
          >
            {option.label}
          </Button>
        ))}
      </div>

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
              disabled={{ before: temporalToPickerDate(start) }}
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

const RECURRENCE_ENDS = [
  { label: "Never", value: "none" },
  { label: "On date", value: "until" },
  { label: "After", value: "count" },
] as const;

/** A recurring event's save, waiting for its scope. */
type PendingSave = Extract<EditRequest, { type: "save" }>;

interface EventEditDialogState {
  pendingSave: PendingSave | null;
  scopeDialogOpen: boolean;
  /** The user's own pick in the scope dialog; null until they pick. */
  selectedScope: RecurrenceScope | null;
  simpleDeleteConfirmOpen: boolean;
}

type EventEditDialogAction =
  | { type: "set-simple-delete-open"; value: boolean }
  | {
      type: "open-scope-dialog";
      pendingSave: PendingSave;
    }
  | { type: "set-scope-dialog-open"; value: boolean }
  | { type: "set-selected-scope"; value: RecurrenceScope };

const eventEditDialogInitialState: EventEditDialogState = {
  pendingSave: null,
  scopeDialogOpen: false,
  selectedScope: null,
  simpleDeleteConfirmOpen: false,
};

function eventEditDialogReducer(
  state: EventEditDialogState,
  action: EventEditDialogAction
): EventEditDialogState {
  switch (action.type) {
    case "set-simple-delete-open":
      return { ...state, simpleDeleteConfirmOpen: action.value };
    case "open-scope-dialog":
      return {
        ...state,
        pendingSave: action.pendingSave,
        scopeDialogOpen: true,
        selectedScope: null,
      };
    case "set-scope-dialog-open":
      return { ...state, scopeDialogOpen: action.value };
    case "set-selected-scope":
      return { ...state, selectedScope: action.value };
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
  readOnlyReason,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: EventEditPopoverProps) {
  const readOnly = readOnlyReason !== null;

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

  const { createEvent, updateEvent, deleteEvent } = useGoogleEventMutations();
  const [recurringDelete, setRecurringDelete] = useAtom(recurringDeleteAtom);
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
  } = dialogState;

  // The form and scope dialog share the series query.
  const seriesMaster = useRecurringEventMaster({
    accountId,
    calendarId,
    enabled: open,
    event,
  });
  const seriesRuleLoaded = Boolean(
    event.recurrence?.length || seriesMaster.ruleReady
  );
  const timeZone = useAtomValue(timezoneAtom);
  const seriesStatus = {
    seriesRuleFailed: seriesMaster.ruleFailed,
    seriesRuleLoaded,
  };

  const buildCloseSaveRequestRef = useRef<(() => EditRequest) | null>(null);

  // The editor stays open ("Saving…") until a save succeeds, so a failed
  // save keeps the edits. Escape and outside clicks wait too.
  const [isSaving, startSaving] = useTransition();
  const savingRef = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const resizeRequested = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const place = useEditorPlace(open, trigger);
  const holdForSave = useCallback(
    (save: Promise<unknown>) => {
      savingRef.current = true;
      startSaving(async () => {
        try {
          await save;
          setOpen(false);
        } catch {
          // The mutation reports the failure; keep the editor and its draft.
        }
        // Not in a `finally`: React Compiler skips the component over it.
        savingRef.current = false;
      });
    },
    [setOpen]
  );

  /** Write the edits, then the calendar move, both with `scope`. */
  const saveEdits = useCallback(
    async (edits: PendingSave, scope: RecurrenceScope) => {
      if (edits.hasDataEdits) {
        await updateEvent.mutateAsync({
          ...edits.variables,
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
      if (edits.calendarChanged) {
        await moveEvent.mutateAsync({
          accountId,
          calendarId,
          destinationCalendarId: edits.calendarChanged.destinationCalendarId,
          eventId: event.id,
          failureMessage: edits.hasDataEdits
            ? SAVED_NOT_MOVED_MESSAGE
            : SAVE_FAILURE_MESSAGE,
          scope,
        });
      }
    },
    [accountId, calendarId, event, moveEvent, updateEvent]
  );

  // The scope the save dialog shows and saves with, worked out each time
  // from the pending edit and the series as loaded now.
  const pendingFacts = pendingSave
    ? saveFacts({
        edited: pendingSave.variables.event,
        event,
        timeZone,
      })
    : { dateMoved: false };
  const saveScopeChanges: EventSaveChanges = {
    calendarMoved: Boolean(pendingSave?.calendarChanged),
    othersMeeting: isOthersMeeting(event),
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
  const commitPendingSave = useCallback(() => {
    if (!pendingSave) {
      return;
    }
    const save = saveEdits(pendingSave, saveScope);
    // The save stays pending until the next one replaces it, so the
    // dialog's words don't change as it fades.
    holdForSave(save);
  }, [holdForSave, pendingSave, saveEdits, saveScope]);

  const restoreTriggerFocus = useCallback(
    (e: Event) => returnFocus(e, trigger.current),
    []
  );
  /** To the editor, unless the block's menu asked. */
  const focusAfterDeleteQuestion = useCallback(
    (e: Event) => returnFocus(e, contentRef.current ?? trigger.current),
    []
  );

  // Asks over the editor, which Cancel goes back to with the edits.
  const handleDelete = useCallback(() => {
    if (savingRef.current) {
      return;
    }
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
          onCloseAutoFocus: focusAfterDeleteQuestion,
          onDelete: () => setOpen(false),
        },
      }));
    } else {
      dispatchDialog({ type: "set-simple-delete-open", value: true });
    }
  }, [
    accountId,
    calendarId,
    event,
    focusAfterDeleteQuestion,
    setOpen,
    setRecurringDelete,
  ]);

  const confirmSimpleDelete = useCallback(() => {
    setOpen(false);
    deleteEvent.mutate({
      accountId,
      calendarId,
      eventId: event.id,
      scope: "this",
    });
    dispatchDialog({ type: "set-simple-delete-open", value: false });
  }, [accountId, calendarId, deleteEvent, event, setOpen]);

  const handleCancel = useCallback(() => {
    if (!savingRef.current) {
      setOpen(false);
    }
  }, [setOpen]);

  const handleSave = useCallback(() => {
    if (savingRef.current) {
      return;
    }
    const request = buildCloseSaveRequestRef.current?.() ?? { type: "none" };
    if (request.type === "invalid") {
      // The form says why.
      return;
    }
    if (request.type === "none") {
      setOpen(false);
      return;
    }

    // A recurring event asks for the scope over the editor, which stays
    // open: Cancel goes back to it with the edits.
    if (request.isRecurring) {
      // The preferred scope is kept as is: the dialog shows the nearest
      // one available, and returns to it once it's on.
      dispatchDialog({ pendingSave: request, type: "open-scope-dialog" });
      return;
    }

    holdForSave(saveEdits(request, "this"));
  }, [holdForSave, saveEdits, setOpen]);

  const dialogOver =
    scopeDialogOpen ||
    simpleDeleteConfirmOpen ||
    recurringDelete?.open === true;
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
        {isControlled ? (
          <PopoverTrigger asChild ref={trigger}>
            {children}
          </PopoverTrigger>
        ) : (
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
        )}
        <PopoverContent
          align="start"
          className="max-h-(--radix-popover-content-available-height) w-[420px] max-w-[calc(100vw-1rem)] space-y-3 overflow-y-auto p-4"
          // Fits the space Radix measured and the window's width, scrolling
          // long notes rather than running off screen.
          collisionPadding={8}
          data-editor={readOnly ? undefined : ""}
          onCloseAutoFocus={restoreTriggerFocus}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            handleCancel();
          }}
          // A question over the editor, its own or a drop's, takes the focus.
          onInteractOutside={(e) => {
            e.preventDefault();
            if (!(e.target as Element).closest('[role="alertdialog"]')) {
              handleCancel();
            }
          }}
          // Editing, focus goes to the editor itself rather than its title
          // (selected, a keystroke would replace it): Tab starts inside,
          // and the calendar's shortcuts stay out of the dialog.
          onOpenAutoFocus={(e) => {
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
          {...place}
        >
          <EventEditForm
            accountId={accountId}
            calendarId={calendarId}
            closeSaveRequestRef={buildCloseSaveRequestRef}
            dialogOver={dialogOver}
            end={end}
            event={event}
            isSaving={isSaving}
            key={event.id}
            mode="edit"
            onCancel={handleCancel}
            onDelete={handleDelete}
            onSave={handleSave}
            open={open}
            readOnlyReason={readOnlyReason}
            seriesMaster={seriesMaster}
            start={start}
          />
        </PopoverContent>
      </Popover>

      <RecurrenceScopeDialog
        // Says why each scope that's off is.
        description={saveDialog.description}
        disabledScopes={saveDialog.disabled}
        onConfirm={commitPendingSave}
        onOpenChange={(value) =>
          dispatchDialog({ type: "set-scope-dialog-open", value })
        }
        onRetry={seriesMaster.ruleFailed ? seriesMaster.retry : undefined}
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
      />

      <AlertDialog
        onOpenChange={(value) =>
          dispatchDialog({ type: "set-simple-delete-open", value })
        }
        open={simpleDeleteConfirmOpen}
      >
        <AlertDialogContent
          enterAgrees
          onCloseAutoFocus={focusAfterDeleteQuestion}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Delete event?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmSimpleDelete}
              variant="destructive"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// Prevent end from preceding start when the user toggles dates out of order.
function clampToStartIfNeeded(start: Date | null, end: Date | null) {
  return { start, end: start && end && end < start ? start : end };
}

function buildCreatePayload(
  values: EventFormValues,
  conferenceData: GoogleEvent["conferenceData"] | null | undefined,
  calendarTimeZone?: string
): CreateRequest {
  const trimmedTitle = values.summary.trim();
  if (!trimmedTitle) {
    return { type: "none" };
  }

  const temporalPayload = buildTemporalPayload(
    values,
    values.recurrence.length ? calendarTimeZone : undefined
  );
  if (!temporalPayload) {
    return { type: "none" };
  }

  return {
    payload: {
      accountId: values.selectedAccountId,
      calendarId: values.selectedCalendarId,
      event: {
        colorId: values.colorId,
        conferenceData: conferenceData ?? undefined,
        description: values.description.trim() || undefined,
        end: temporalPayload.end,
        location: values.location.trim() || undefined,
        recurrence: values.recurrence.length ? values.recurrence : undefined,
        start: temporalPayload.start,
        summary: trimmedTitle,
      },
    },
    type: "create",
  };
}

function buildEditPayload(
  values: EventFormValues,
  ctx: {
    accountId: string;
    calendarId: string;
    conferenceData: GoogleEvent["conferenceData"] | null | undefined;
    calendarTimeZone?: string;
    event: GoogleEvent;
    hasEdits: boolean;
    masterRecurrence: string[] | null | undefined;
    /** The user used the Repeat control. */
    recurrenceEdited: boolean;
    /** The zone the editor shows days in. */
    timeZone: string;
  }
): EditRequest {
  const calendarChanged = values.selectedCalendarId !== ctx.calendarId;
  if (!(ctx.hasEdits || calendarChanged)) {
    return { type: "none" };
  }
  const isRecurring = isRecurringGoogleEvent(ctx);
  const temporalPayload = buildTemporalPayload(
    values,
    values.recurrence.length || isRecurring
      ? (ctx.calendarTimeZone ?? ctx.timeZone)
      : undefined
  );
  if (!temporalPayload) {
    return { type: "none" };
  }

  const patternChanged = repeatChanged({
    edited: ctx.recurrenceEdited,
    recurrence: values.recurrence,
    source: savedSeriesRecurrence(ctx.event, ctx.masterRecurrence),
  });
  let defaultScope: RecurrenceScope = "all";
  if (ctx.event.recurringEventId && !calendarChanged) {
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
      end: withEditedTime(ctx.event.end, temporalPayload.end),
      location: values.location ?? "",
      recurrence: patternChanged ? values.recurrence : undefined,
      start: withEditedTime(ctx.event.start, temporalPayload.start),
      summary: values.summary.trim(),
    },
    eventId: ctx.event.id,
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

function MeetingSection({
  meetingLink,
  isConferencePending,
  onCreateMeeting,
}: {
  meetingLink: MeetingLink | null;
  isConferencePending: boolean;
  onCreateMeeting: () => void;
}) {
  if (meetingLink) {
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground text-xs leading-none font-medium">
          Meeting
        </p>
        <Button asChild size="sm" type="button" variant="outline">
          <a href={meetingLink.url} rel="noreferrer" target="_blank">
            <Video className="size-3" />
            Join {meetingLink.label}
          </a>
        </Button>
      </div>
    );
  }

  if (isConferencePending) {
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground text-xs leading-none font-medium">
          Meeting
        </p>
        <div className="text-muted-foreground text-xs">
          Google Meet will be created when you save.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-xs leading-none font-medium">
        Meeting
      </p>
      <Button
        onClick={onCreateMeeting}
        size="sm"
        type="button"
        variant="outline"
      >
        <Video className="size-3" />
        Add Google Meet
      </Button>
    </div>
  );
}

function EventColorAndTitleRow({
  colorEntries,
  selectedColorId,
  calendarFallbackColor,
  isCreateMode,
  readTitle,
  summary,
  onSelectColor,
  onSummaryChange,
}: {
  colorEntries: [string, { background?: string; foreground?: string }][];
  selectedColorId: string | undefined;
  calendarFallbackColor: string | undefined;
  isCreateMode: boolean;
  /** What it's saved as, when a part of `summary` was read as a time. */
  readTitle: string | null;
  summary: string;
  onSelectColor: (colorKey: string | undefined) => void;
  onSummaryChange: (value: string) => void;
}) {
  const readTitleId = useId();
  const displayColor =
    colorEntries.find(([key]) => key === selectedColorId)?.[1]?.background ??
    calendarFallbackColor;

  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <Popover>
        <PopoverTrigger asChild>
          <button
            aria-label="Pick color"
            className={cn(
              "size-8 rounded-full border-2 shadow-sm transition",
              selectedColorId ? "border-transparent" : "border-muted"
            )}
            style={{ background: displayColor }}
            type="button"
          />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[220px]">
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

      <Input
        aria-describedby={isCreateMode ? readTitleId : undefined}
        className="flex-1"
        onChange={(e) => onSummaryChange(e.target.value)}
        placeholder={isCreateMode ? "Event title (required)" : "Event title"}
        // It would underline "monday" and "8am", which are read as the time.
        spellCheck={isCreateMode ? false : undefined}
        value={summary}
      />
      {isCreateMode && (
        // As under a new task's title.
        <p
          className="text-muted-foreground h-5 basis-full truncate pt-1 pl-11 text-xs"
          id={readTitleId}
          title={readTitle ?? undefined}
        >
          {readTitle && (
            <>
              Saves as <span className="text-foreground">“{readTitle}”</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}

const REPEATS_PREFIX = /^Repeats /u;
const FIRST_LETTER = /^./u;
const WEEKLY_ON = /^Weekly on /u;

/** "Repeats weekly on Mon" as the Repeat button says it: "Weekly on Mon". */
function repeatRuleLabel(
  recurrenceRule: string | undefined,
  startDay: Temporal.PlainDate | null
): string | null {
  const repeats = recurrenceRule
    ? describeEventRecurrence({
        rules: [recurrenceRule],
        start: startDay ?? undefined,
      })
    : null;
  return repeats
    ? repeats
        .replace(REPEATS_PREFIX, "")
        .replace(FIRST_LETTER, (c) => c.toUpperCase())
    : null;
}

function RepeatChipText({ rule }: { rule: string }) {
  return (
    <span className="min-w-0 truncate">
      {rule
        .replace(WEEKLY_ON, "")
        .replace(FIRST_LETTER, (c) => c.toUpperCase())}
    </span>
  );
}

/**
 * In place of the repeat chip when the series' rule didn't load: its repeat
 * can't be edited from a copy that may be old, so say so and offer to load
 * it again.
 */
function RepeatRetryButton({
  besideRule,
  onRetry,
}: {
  /** A known (older) rule is shown beside it, so the icon is already there. */
  besideRule: boolean;
  onRetry: () => void;
}) {
  const reason = besideRule
    ? "The series' repeat didn't refresh. Retry"
    : "The series' repeat didn't load. Retry";
  return (
    <Button
      aria-label={reason}
      // Shares its row with the repeat chip.
      className="h-8 min-w-0 shrink gap-1.5 px-2 text-xs"
      onClick={onRetry}
      size="sm"
      title={reason}
      variant="outline"
    >
      {besideRule ? null : <Repeat className="size-4 shrink-0" />}
      <span className="truncate">Retry repeat</span>
    </Button>
  );
}

function RepeatControl({
  allDay,
  unavailable,
  onRecurrenceChange,
  recurrenceRule,
  ruleLabel,
  startDay,
  seriesTimeZone,
}: {
  allDay: boolean;
  /**
   * The occurrence's series rule hasn't loaded yet: it repeats, but how
   * isn't known, so it mustn't read as "doesn't repeat".
   */
  unavailable: boolean;
  onRecurrenceChange: (rule: string | null) => void;
  recurrenceRule: string | undefined;
  ruleLabel: string | null;
  startDay: Temporal.PlainDate | null;
  seriesTimeZone: string;
}) {
  const waiting = unavailable && !ruleLabel;
  const ruleText = waiting ? "Loading repeat…" : ruleLabel;
  const repeatLabel = ruleText;
  // While the series' rule isn't usable (it's being fetched again), an
  // open editor closes and its changes are dropped: one then would keep
  // the old rule.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (unavailable) {
      setOpen(false);
    }
  }, [unavailable]);
  return (
    <Popover onOpenChange={setOpen} open={open && !unavailable}>
      <PopoverTrigger asChild>
        <Button
          aria-label={
            waiting ? "Loading repeat…" : `Repeat: ${repeatLabel ?? "None"}`
          }
          className={cn(
            // A long rule is cut short, not wider than the editor.
            repeatLabel ? "h-8 min-w-0 shrink gap-1.5 px-2 text-xs" : "size-8"
          )}
          disabled={unavailable}
          size={repeatLabel ? "sm" : "icon"}
          title={repeatLabel ?? "Repeat"}
          variant={repeatLabel ? "secondary" : "outline"}
        >
          <Repeat className="size-4 shrink-0" />
          {ruleLabel ? <RepeatChipText rule={ruleLabel} /> : null}
          {waiting ? <span className="truncate">{ruleText}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[360px] max-w-[calc(100vw-1rem)]"
        collisionPadding={8}
      >
        <RecurrenceEditor
          allDay={allDay}
          onChange={(rule) => {
            if (!unavailable) {
              onRecurrenceChange(rule);
            }
          }}
          recurrenceRule={recurrenceRule}
          start={startDay ?? Temporal.Now.plainDateISO(seriesTimeZone)}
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

function EventAllDayAndRecurrenceRow({
  allDay,
  onToggleAllDay,
  seriesMaster,
  recurrenceRule,
  hasSavedRule,
  startDay,
  seriesTimeZone,
  onRecurrenceChange,
  calendarOptions,
  calendarValue,
  onCalendarChange,
}: {
  allDay: boolean;
  onToggleAllDay: () => void;
  seriesMaster: ReturnType<typeof useRecurringEventMaster> | undefined;
  recurrenceRule: string | undefined;
  /** Whether a rule was saved before any edits here. */
  hasSavedRule: boolean;
  /** The current form day in the series' zone. */
  startDay: Temporal.PlainDate | null;
  /** The series' zone (the app's for a new one), where its days count. */
  seriesTimeZone: string;
  onRecurrenceChange: (rule: string | null) => void;
  calendarOptions: {
    accountId: string;
    calendarId: string;
    label: string;
    color?: string;
  }[];
  calendarValue: string;
  onCalendarChange: (value: string) => void;
}) {
  const ruleLabel = repeatRuleLabel(recurrenceRule, startDay);
  // Wait for the occurrence's rule. A change made before it arrives
  // would be compared against nothing.
  const unavailable = seriesMaster?.ruleUnavailable ?? false;
  const recurrenceWaitReason = seriesMaster?.rulePaused
    ? "Repeat loads when you're online"
    : undefined;
  const waitShown = Boolean(recurrenceWaitReason) && !ruleLabel;
  const retry =
    !recurrenceWaitReason && seriesMaster?.ruleFailed
      ? seriesMaster.retry
      : undefined;
  // What the live region says: why the repeat waits, or that it didn't
  // load. Filled after mount: a live region that mounts already filled
  // often isn't announced (an editor opened offline).
  const announcement = repeatAnnouncement(
    recurrenceWaitReason,
    Boolean(retry),
    Boolean(ruleLabel)
  );
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    setAnnounced(announcement);
  }, [announcement]);
  // An event that repeats has a row for it from the start: wrapping only once
  // a long rule has loaded would move everything around it. A repeat that's
  // being chosen doesn't make the row, or its picker would move.
  const repeats = unavailable || hasSavedRule;
  const repeat = (
    <div className={repeats ? "flex w-full gap-2" : "contents"}>
      {/* A known rule stays, dimmed, while it can't be used; with none
        known, the wait or the retry stands in for the chip. */}
      {waitShown || (retry && !ruleLabel) ? null : (
        <RepeatControl
          allDay={allDay}
          onRecurrenceChange={onRecurrenceChange}
          recurrenceRule={recurrenceRule}
          ruleLabel={ruleLabel}
          seriesTimeZone={seriesTimeZone}
          startDay={startDay}
          unavailable={unavailable}
        />
      )}
      {/* Offline: why the repeat waits ("Offline", the full reason for
        screen readers), in a live region that stays mounted and fills
        after it mounts, so it's announced. A retry would only wait too.
        A failed load is announced there as well. */}
      <span
        className={
          recurrenceWaitReason
            ? "text-muted-foreground flex h-8 min-w-0 shrink-0 items-center gap-1.5 text-xs"
            : "sr-only"
        }
        role="status"
      >
        {recurrenceWaitReason ? (
          <>
            {waitShown ? (
              <Repeat aria-hidden className="size-4 shrink-0" />
            ) : null}
            <span aria-hidden>Offline</span>
          </>
        ) : null}
        <span className="sr-only">{announced}</span>
      </span>
      {retry ? (
        <RepeatRetryButton besideRule={Boolean(ruleLabel)} onRetry={retry} />
      ) : null}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        aria-pressed={allDay}
        className="gap-2 text-xs"
        onClick={onToggleAllDay}
        size="sm"
        type="button"
        variant="outline"
      >
        <div
          aria-hidden
          className={cn(
            "flex size-4 items-center justify-center rounded border transition-colors",
            allDay
              ? "border-primary bg-primary text-primary-foreground"
              : "border-muted-foreground/50 bg-transparent"
          )}
        >
          {allDay ? <Check className="size-3" /> : null}
        </div>
        All day
      </Button>
      {repeats ? null : repeat}
      <Select onValueChange={onCalendarChange} value={calendarValue}>
        <SelectTrigger
          aria-label="Calendar"
          className="ml-auto h-8 w-auto max-w-44 min-w-28 shrink-0 gap-1.5 px-2 text-xs"
        >
          <SelectValue placeholder="Calendar" />
        </SelectTrigger>
        <SelectContent>
          {calendarOptions.map((c) => (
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
      {repeats ? repeat : null}
    </div>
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
  const locationId = useId();
  return (
    <div className="space-y-2">
      <Label
        className="text-muted-foreground text-xs font-medium"
        htmlFor={locationId}
      >
        Location
      </Label>
      {/* Not Base UI's Combobox: it empties the box when nothing is picked. */}
      <Autocomplete
        filter={null}
        items={suggestions.map(({ description }) => description)}
        onOpenChange={onOpenChange}
        onValueChange={onValueChange}
        open={locationPopoverOpen}
        openOnInputClick
        value={location}
      >
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <ComboboxInput
              className="w-full"
              id={locationId}
              label="location"
              onFocus={onFocusInput}
              placeholder="Where?"
              showClear={Boolean(location)}
            />
          </div>
          {mapsUrl ? (
            <Button asChild size="icon" type="button" variant="outline">
              <a href={mapsUrl} rel="noreferrer" target="_blank">
                <MapPin className="size-3" />
                <span className="sr-only">Open in Google Maps</span>
              </a>
            </Button>
          ) : null}
        </div>
        <ComboboxContent align="start" sideOffset={6}>
          <ComboboxList>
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
              {isSearching ? "Searching…" : "No matches found."}
            </ComboboxEmpty>
          </ComboboxList>
        </ComboboxContent>
      </Autocomplete>
    </div>
  );
}

function resolveWatchedDefaults(watched: Partial<EventFormValues>) {
  return {
    allDay: watched.allDay ?? false,
    colorId: watched.colorId,
    description: watched.description ?? "",
    endDate: watched.endDate ?? null,
    endMoment: watched.endMoment,
    endTime: watched.endTime ?? "",
    location: watched.location ?? "",
    recurrence: watched.recurrence ?? [],
    selectedAccountId: watched.selectedAccountId ?? "",
    selectedCalendarId: watched.selectedCalendarId ?? "",
    startDate: watched.startDate ?? null,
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
  event: GoogleEvent,
  /** It moved to another day (rather than took a new time on its own). */
  moved: boolean,
  timeZone: string
): ScopeDialogSubject | undefined {
  const edited = pendingSave?.variables.event;
  if (!edited) {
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

function EventGuests({
  event,
  ownCalendar,
}: {
  event: GoogleEvent | undefined;
  ownCalendar: boolean;
}) {
  const people = eventPeople(event?.attendees);
  if (!people.length) {
    return null;
  }
  const answer = invitationAnswer(event, ownCalendar);
  const organizer = event?.organizer?.displayName ?? event?.organizer?.email;
  return (
    <section className="space-y-2 text-xs">
      <h3 className="text-muted-foreground font-medium">
        Guests{people.length > 1 && ` · ${people.length}`}
      </h3>
      {answer && (
        <div>
          <div className="flex justify-between">
            <span>Your answer</span>
            <span>{answer}</span>
          </div>
          {organizer && (
            <p className="text-muted-foreground wrap-anywhere">
              Invited by {organizer}
            </p>
          )}
        </div>
      )}
      <ul className="space-y-2">
        {people.map((guest) => (
          <li
            className="flex items-start justify-between gap-3"
            key={guest.email ?? guest.id ?? guest.displayName}
          >
            <div className="min-w-0 wrap-anywhere">
              <p>
                {guest.displayName ?? guest.email ?? "Guest"}
                {guest.self && ownCalendar && " (you)"}
              </p>
              {guest.displayName && guest.email && (
                <p className="text-muted-foreground">{guest.email}</p>
              )}
            </div>
            <span className="text-muted-foreground shrink-0">
              {guestAnswer(guest)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A locked, Gmail, or birthday event, shown as information rather than a
 * disabled form: why it can't be edited, then what people open it for (the
 * time, joining the call, the place on a map, the notes to copy).
 */
function ReadOnlyEventDetails({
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
  guests: ReactNode;
  calendarColor: string | undefined;
  calendarLabel: string | undefined;
  description: string;
  event: GoogleEvent;
  location: string;
  mapsUrl: string | null;
  meetingLink: MeetingLink | null;
  onClose: () => void;
  reason: string;
  /** The series' RRULEs (the event's own, or its master's). */
  recurrence: string[];
  /** The displayed start day, used for implicit repeat days. */
  repeatDay: Temporal.PlainDate | null;
  /** The series' zone, where its end day is counted. */
  seriesTimeZone: string;
  start: Date;
  summary: string;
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
  const notes = description.trim();
  return (
    <div className="space-y-3 text-sm">
      <div className="bg-muted/40 flex items-start gap-2 rounded-md border px-3 py-2 text-xs">
        <Lock className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
        <p className="text-muted-foreground">{reason}</p>
      </div>
      <div className="space-y-1">
        <p className="text-base font-medium">{eventTitle({ summary })}</p>
        <p className="text-muted-foreground">{eventWhen(event, timeZone)}</p>
        {repeats ? <p className="text-muted-foreground">{repeats}</p> : null}
        {calendarName ? (
          <p className="text-muted-foreground flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ backgroundColor: calendarColor ?? "currentColor" }}
            />
            {calendarName}
          </p>
        ) : null}
      </div>
      {meetingLink ? (
        <Button asChild size="sm" type="button" variant="outline">
          <a href={meetingLink.url} rel="noreferrer" target="_blank">
            <Video className="size-3" />
            Join {meetingLink.label}
          </a>
        </Button>
      ) : null}
      {mapsUrl ? (
        <p className="flex items-start gap-1.5">
          <MapPin className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
          <a
            className="underline underline-offset-2"
            href={mapsUrl}
            rel="noreferrer"
            target="_blank"
          >
            {location}
          </a>
        </p>
      ) : null}
      {guests}
      {notes ? <p className="whitespace-pre-wrap">{notes}</p> : null}
      {/* Close stays in view while long notes scroll (the popover's p-4
          is offset so nothing shows beneath it). */}
      <div className="bg-popover sticky -bottom-4 -mx-4 -mb-4 flex justify-end px-4 pt-2 pb-4">
        <Button onClick={onClose} size="sm" type="button" variant="ghost">
          Close
        </Button>
      </div>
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
  const moved = moveEventFormStart(values, next, timeZone);
  const dirty = { shouldDirty: true };
  setValue("startDate", moved.startDate, dirty);
  setValue("endDate", moved.endDate, dirty);
  setValue("startTime", moved.startTime, dirty);
  setValue("endTime", moved.endTime, dirty);
  setValue("startMoment", moved.startMoment, dirty);
  setValue("endMoment", moved.endMoment, dirty);
}

function EventFormActionRow({
  saveDisabled,
  saving,
  onDelete,
  onCancel,
  onSave,
}: {
  saveDisabled: boolean;
  /** Saving: the row waits, and Save says so. */
  saving: boolean;
  onDelete: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <>
      <Separator />
      <div className="flex items-center gap-2">
        <Button
          className="text-destructive hover:bg-destructive hover:text-destructive-foreground gap-1.5"
          onClick={onDelete}
          size="sm"
          type="button"
          variant="outline"
        >
          <Trash2 className="size-3.5" />
          Delete
        </Button>
        <div className="ml-auto flex gap-2">
          <Button onClick={onCancel} size="sm" type="button" variant="ghost">
            Cancel
          </Button>
          <Button
            disabled={saveDisabled}
            onClick={onSave}
            size="sm"
            type="button"
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </>
  );
}

type BuildRequest = () => EditRequest | CreateRequest;

type EventFormProps = {
  accountId: string;
  calendarId: string;
  start: Date;
  end: Date;
  /** A save is running: the fields are read-only and Save says "Saving…". */
  isSaving: boolean;
  onSave: () => void;
  headerContent?: ReactNode;
} & (
  | {
      mode: "create";
      closeSaveRequestRef: React.Ref<() => CreateRequest>;
      createInteropRef: React.Ref<CalendarCreateFormInterop>;
      /** Draws the event it would make in the days. */
      showsNewItem: boolean;
    }
  | {
      mode: "edit";
      event: GoogleEvent;
      seriesMaster: ReturnType<typeof useRecurringEventMaster>;
      closeSaveRequestRef: React.Ref<() => EditRequest>;
      onCancel: () => void;
      onDelete: () => void;
      open: boolean;
      /** A dialog is open over the editor, which then takes no shortcuts. */
      dialogOver: boolean;
      readOnlyReason: string | null;
    }
);

export function EventEditForm(props: EventFormProps) {
  const { accountId, calendarId, start, end, isSaving, onSave, headerContent } =
    props;
  const isCreateMode = props.mode === "create";
  const edit = isCreateMode ? null : props;
  const event = edit?.event;
  const seriesMaster = edit?.seriesMaster;
  const onDelete = edit?.onDelete;
  const canDelete = Boolean(
    edit?.open && edit.readOnlyReason === null && !edit.dialogOver
  );
  // Delete hotkey - only active when popover is open in edit mode, skips text inputs
  // Uses "backspace" for Mac compatibility (Mac's delete key = backspace)
  useHotkeys(
    "backspace, delete",
    (e) => {
      const target = e.target as HTMLElement;
      const tagName = target.tagName.toLowerCase();
      if (!onDelete || tagName === "input" || tagName === "textarea") {
        return;
      }
      e.preventDefault();
      onDelete();
    },
    // Not behind a dialog over the editor (the scope or delete question).
    { enabled: canDelete },
    [canDelete, onDelete]
  );
  // Closing the popover alone discards edits; the wrapper owns saves and dialogs.
  const hasUserEditedRef = useRef(false);
  useKeepGridLayout(() => {
    if (!hasUserEditedRef.current) {
      edit?.onCancel();
    }
  });
  /** The user used the Repeat control; only then is the repeat saved. */
  const recurrenceEditedRef = useRef(false);
  // Days in the zone the app shows (and saves) times in.
  const timeZone = useAtomValue(timezoneAtom);

  // Use the event zone for displaying the repeat end date.
  const seriesTimeZone = event?.start.timeZone ?? timeZone;

  const isAllDay = Boolean(event?.start?.date);
  // All-day dates go to the pickers as local dates. (new Date("2026-11-12")
  // is UTC midnight, which is the day before west of UTC, and saving would
  // then move the event a day earlier.)
  const startDay = event?.start?.date;
  const initialStartDate = useMemo(
    () =>
      startDay
        ? temporalToPickerDate(Temporal.PlainDate.from(startDay))
        : start,
    [startDay, start]
  );

  const endDay = isAllDay ? event?.end?.date : undefined;
  const initialEndDate = useMemo(
    () =>
      endDay
        ? // Google all-day events use exclusive end date, subtract 1 day for display
          temporalToPickerDate(
            Temporal.PlainDate.from(endDay).subtract({ days: 1 })
          )
        : end,
    [endDay, end]
  );

  const recurrenceSource = useMemo(
    () =>
      event ? savedSeriesRecurrence(event, seriesMaster?.data?.recurrence) : [],
    [event, seriesMaster?.data?.recurrence]
  );

  const initialValues = useMemo<EventFormValues>(
    () => ({
      allDay: isAllDay,
      colorId: event?.colorId,
      description: event?.description ?? "",
      endDate: initialEndDate,
      endMoment: isAllDay
        ? undefined
        : Temporal.Instant.fromEpochMilliseconds(initialEndDate.getTime())
            .toZonedDateTimeISO(Temporal.Now.timeZoneId())
            .toString(),
      // An all-day event made timed starts at 9 to 10 AM, as on the phone.
      endTime: isAllDay ? "10:00" : formatTimeString(initialEndDate),
      location: event?.location ?? "",
      recurrence: recurrenceSource,
      selectedAccountId: accountId,
      selectedCalendarId: calendarId,
      startDate: initialStartDate,
      startMoment: isAllDay
        ? undefined
        : Temporal.Instant.fromEpochMilliseconds(initialStartDate.getTime())
            .toZonedDateTimeISO(Temporal.Now.timeZoneId())
            .toString(),
      startTime: isAllDay ? "09:00" : formatTimeString(initialStartDate),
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
  const watchedValues = resolveWatchedDefaults(useWatch({ control }));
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
    summary: watchedValues.summary,
  });
  /** A change to the times by hand, which the title then leaves alone. */
  const editWhen = (change: () => void) => {
    hasUserEditedRef.current = true;
    editTitleTimes(change);
  };
  // A move or resize while the editor is open updates its times, keeping
  // any other unsaved edits, so Save can't write the old times back.
  const scheduleKey = `${initialStartDate.getTime()}|${initialEndDate.getTime()}`;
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
  // What was last typed there, not a saved or picked place: opening an event
  // or picking a place asks for no search.
  const [typedLocation, setTypedLocation] = useState("");

  const locationQuery = watchedValues.location.trim();
  const { canSearch, results: locationSearch } =
    useLocationSearch(typedLocation);
  const locationSuggestions = locationSearch.data ?? [];
  // Pending as well: the search starts a moment after the first letters.
  const isLocationSearching =
    locationSearch.isPending || locationSearch.isFetching;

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
  const isConferencePending = Boolean(pendingConference?.createRequest);
  const mapsUrl = locationQuery ? getMapsSearchUrl(locationQuery) : null;
  // Closed while a save runs: its suggestions render outside the fieldset.
  const locationPopoverOpen = locationOpen && !isSaving && canSearch;

  const { selectedAccountId, selectedCalendarId } = watchedValues;

  const paletteForAccount = useAtomValue(
    normalizedGoogleColorsAtomFamily(selectedAccountId)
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
      c.accountId === selectedAccountId && c.calendar.id === selectedCalendarId
  );
  const calendarFallbackColor = pastelizeColor(
    calendar?.calendar.backgroundColor
  );

  const colorEntries = useMemo(
    () =>
      paletteForAccount?.event ? Object.entries(paletteForAccount.event) : [],
    [paletteForAccount]
  );

  const moveStart = (next: {
    date?: Temporal.PlainDate;
    time?: Temporal.PlainTime;
  }) => {
    editWhen(() => applyMovedStart(getValues(), setValue, next, timeZone));
  };

  const handleTimeChange = (field: "startTime" | "endTime", value: string) => {
    if (field === "startTime" && getValues("startDate")) {
      moveStart({ time: Temporal.PlainTime.from(value) });
      return;
    }
    editWhen(() => {
      // A new event's title can still move it: `readEventForm` gives its day.
      if (field === "endTime" && !isCreateMode) {
        const endDate = endDateFor(getValues(), value);
        setValue("endDate", endDate, { shouldDirty: true });
      }
      setValue(field, value, { shouldDirty: true });
    });
  };

  const handleLocationChange = useCallback(
    (value: string, { reason }: { reason: string }) => {
      // Base UI empties the box on Escape. Here Escape leaves the editor.
      if (reason === "escape-key") {
        return;
      }
      hasUserEditedRef.current = true;
      setValue("location", value, { shouldDirty: true });
      setLocationOpen(reason === "input-change");
      if (reason !== "item-press") {
        setTypedLocation(value);
      }
    },
    [setValue]
  );

  const handleCreateMeeting = useCallback(() => {
    hasUserEditedRef.current = true;
    const nextConference = buildGoogleMeetConferenceData();
    pendingConferenceRef.current = nextConference;
    setPendingConference(nextConference);
    if (!isCreateMode) {
      onSave();
    }
  }, [isCreateMode, onSave]);

  // Recheck the current values on every save path, including shortcuts and
  // Add Meet, which can run before the form renders the last change.
  useImperativeHandle<BuildRequest, BuildRequest>(
    props.closeSaveRequestRef,
    () => () => {
      const values = getValues();
      if (formBlockedReason(values, recurrenceSource, seriesTimeZone)) {
        return { type: "invalid" };
      }
      const conferenceData = pendingConferenceRef.current ?? pendingConference;
      if (props.mode === "create") {
        return buildCreatePayload(
          { ...values, summary: savedTitle(values.summary) },
          conferenceData,
          calendar?.calendar.timeZone
        );
      }
      return buildEditPayload(values, {
        accountId,
        calendarId,
        calendarTimeZone: calendar?.calendar.timeZone,
        conferenceData: conferenceData ?? props.event.conferenceData,
        event: props.event,
        hasEdits: hasUserEditedRef.current,
        masterRecurrence: props.seriesMaster.data?.recurrence,
        recurrenceEdited: recurrenceEditedRef.current,
        timeZone,
      });
    }
  );

  // The times handed to the Task tab: a reading that lands while it's open
  // isn't what the Task tab hands back.
  const handedToTaskRef = useRef<EventFormValues | null>(null);
  const applySharedFields = useCallback(
    (fields: CalendarCreateSharedFields) => {
      const { startDate, startTime } = fields;
      const nextEnd = buildSharedEndFields(
        startDate,
        startTime,
        fields.durationMinutes
      );

      const shown = handedToTaskRef.current ?? getValues();
      hasUserEditedRef.current = true;
      pendingConferenceRef.current = null;
      setPendingConference(null);
      setValue("summary", fields.title);
      setValue("description", fields.description);
      setValue("startDate", startDate);
      setValue("endDate", nextEnd.endDate);
      setValue("startTime", startTime);
      setValue("endTime", nextEnd.endTime);
      setValue("allDay", false);
      setValue("startMoment", undefined);
      setValue("endMoment", undefined);
      setValue("location", "");
      setTypedLocation("");
      setValue("colorId", undefined);
      setValue("recurrence", []);
      titleTimesFromTaskTab(shown, getValues());
    },
    [getValues, setValue, titleTimesFromTaskTab]
  );

  const getSharedFields = useCallback(() => {
    handedToTaskRef.current = getValues();
    return getSharedFieldsFromEventValues(handedToTaskRef.current);
  }, [getValues]);

  useImperativeHandle(
    isCreateMode ? props.createInteropRef : undefined,
    () => ({
      applySharedFields,
      getSharedFields,
      settle: settleTitle,
    })
  );

  const formStartDay = eventStartDay(
    buildTemporalPayload(watchedValues)?.start,
    seriesTimeZone
  );
  const blockedReason = formBlockedReason(
    watchedValues,
    recurrenceSource,
    seriesTimeZone
  );
  const startTimeValue = watchedValues.allDay ? "" : watchedValues.startTime;
  const endTimeValue = watchedValues.allDay ? "" : watchedValues.endTime;
  useShowNewItem(isCreateMode && props.showsNewItem, {
    ...getSharedFieldsFromEventValues(watchedValues),
    startTime: startTimeValue,
    title: readTitle ?? watchedValues.summary,
  });
  const recurrenceRule = getPrimaryRecurrenceRule(watchedValues.recurrence);

  const source = calendars.find(
    (c) => c.accountId === accountId && c.calendar.id === calendarId
  );
  const guests = (
    <EventGuests
      event={event}
      ownCalendar={source?.calendar.accessRole === "owner"}
    />
  );
  if (edit && edit.readOnlyReason !== null) {
    return (
      <ReadOnlyEventDetails
        calendarColor={source?.calendar.backgroundColor}
        calendarLabel={source?.calendar.summary}
        description={watchedValues.description}
        event={edit.event}
        guests={guests}
        location={locationQuery}
        mapsUrl={mapsUrl}
        meetingLink={meetingLink}
        onClose={edit.onCancel}
        reason={edit.readOnlyReason}
        recurrence={recurrenceSource}
        repeatDay={formStartDay}
        seriesTimeZone={seriesTimeZone}
        start={start}
        summary={watchedValues.summary}
      />
    );
  }

  return (
    <fieldset className="min-w-0 space-y-3" disabled={isSaving}>
      {headerContent ? <div>{headerContent}</div> : null}
      <EventColorAndTitleRow
        calendarFallbackColor={calendarFallbackColor}
        colorEntries={colorEntries}
        isCreateMode={isCreateMode}
        onSelectColor={(colorKey) => {
          hasUserEditedRef.current = true;
          setValue("colorId", colorKey, { shouldDirty: true });
        }}
        onSummaryChange={(value) => {
          hasUserEditedRef.current = true;
          setValue("summary", value, { shouldDirty: true });
        }}
        readTitle={readTitle}
        selectedColorId={watchedValues.colorId}
        summary={watchedValues.summary}
      />
      <Textarea
        onChange={(e) => {
          hasUserEditedRef.current = true;
          setValue("description", e.target.value, { shouldDirty: true });
        }}
        placeholder="Add details..."
        value={watchedValues.description}
      />
      <Separator />
      <EventAllDayAndRecurrenceRow
        allDay={watchedValues.allDay}
        calendarOptions={calendarPickerOptions}
        calendarValue={`${selectedAccountId}::${selectedCalendarId}`}
        hasSavedRule={recurrenceSource.length > 0}
        onCalendarChange={(val) => {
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
        onToggleAllDay={() =>
          editWhen(() =>
            setValue("allDay", !watchedValues.allDay, { shouldDirty: true })
          )
        }
        recurrenceRule={recurrenceRule}
        seriesMaster={seriesMaster}
        seriesTimeZone={seriesTimeZone}
        startDay={formStartDay}
      />
      <div className="grid grid-cols-2 gap-2">
        <Controller
          control={control}
          name="startDate"
          render={({ field }) => (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  className={cn(
                    "justify-start gap-2 text-left text-xs font-medium",
                    !field.value && "text-muted-foreground"
                  )}
                  variant="outline"
                >
                  <CalendarIcon className="size-4" />
                  {field.value
                    ? formatPlainDate(pickerDateToTemporal(field.value), {
                        day: "numeric",
                        month: "short",
                      })
                    : "Start date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  // Opens on the event's month, not today's.
                  defaultMonth={field.value ?? undefined}
                  mode="single"
                  onSelect={(date) => {
                    if (date && getValues("startDate")) {
                      moveStart({ date: pickerDateToTemporal(date) });
                      return;
                    }
                    const next = date ?? null;
                    const clamped = clampToStartIfNeeded(
                      next,
                      watchedValues.endDate
                    );
                    editWhen(() => {
                      field.onChange(clamped.start);
                      setValue("endDate", clamped.end, { shouldDirty: true });
                    });
                  }}
                  selected={field.value ?? undefined}
                />
              </PopoverContent>
            </Popover>
          )}
        />

        <Controller
          control={control}
          name="endDate"
          render={({ field }) => (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  className={cn(
                    "justify-start gap-2 text-left text-xs font-medium",
                    !field.value && "text-muted-foreground"
                  )}
                  variant="outline"
                >
                  <CalendarIcon className="size-4" />
                  {field.value
                    ? formatPlainDate(pickerDateToTemporal(field.value), {
                        day: "numeric",
                        month: "short",
                      })
                    : "End date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                  // Opens on the event's month, not today's.
                  defaultMonth={field.value ?? undefined}
                  mode="single"
                  onSelect={(date) => {
                    const next = date ?? null;
                    const clamped = clampToStartIfNeeded(
                      watchedValues.startDate,
                      next
                    );
                    editWhen(() => field.onChange(clamped.end));
                  }}
                  selected={field.value ?? undefined}
                />
              </PopoverContent>
            </Popover>
          )}
        />
      </div>
      {watchedValues.allDay ? null : (
        <div className="grid grid-cols-2 gap-2">
          <TimePicker
            onChange={(v) => handleTimeChange("startTime", v)}
            placeholder="Start time"
            value={startTimeValue}
          />
          <TimePicker
            after={startTimeValue}
            id="event-end-time"
            onChange={(v) => handleTimeChange("endTime", v)}
            placeholder="End time"
            value={endTimeValue}
          />
        </div>
      )}
      {blockedReason ? (
        <p className="text-destructive text-xs" role="alert">
          {blockedReason}
        </p>
      ) : null}
      <MeetingSection
        isConferencePending={isConferencePending}
        meetingLink={meetingLink}
        onCreateMeeting={handleCreateMeeting}
      />
      <EventLocationCombobox
        isSearching={isLocationSearching}
        location={watchedValues.location}
        locationPopoverOpen={locationPopoverOpen}
        mapsUrl={mapsUrl}
        onFocusInput={() => setLocationOpen(true)}
        onOpenChange={setLocationOpen}
        onValueChange={handleLocationChange}
        suggestions={locationSuggestions}
      />
      {guests}
      {edit ? (
        <EventFormActionRow
          onCancel={edit.onCancel}
          onDelete={edit.onDelete}
          onSave={onSave}
          saveDisabled={blockedReason !== null}
          saving={isSaving}
        />
      ) : null}
    </fieldset>
  );
}
