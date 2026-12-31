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
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
} from "@kompose/state/atoms/current-date";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import { mergeEventEdits } from "@kompose/state/event-reading";
import { describeEventRecurrence } from "@kompose/state/event-recurrence-words";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import {
  getPrimaryRecurrenceRule,
  isRecurringGoogleEvent,
  repeatChanged,
  setPrimaryRecurrenceRule,
} from "@kompose/state/google-event-recurrence";
import {
  eventStartDay,
  withEditedTime,
} from "@kompose/state/google-event-times";
import {
  EVENT_CREATE_FAILURE_MESSAGE,
  SAVE_FAILURE_MESSAGE,
} from "@kompose/state/held-save";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useLocationSearch } from "@kompose/state/hooks/use-location-search";
import { useMoveGoogleEventMutation } from "@kompose/state/hooks/use-move-google-event-mutation";
import { useRecurringEventMaster } from "@kompose/state/hooks/use-recurring-event-master";
import { getMapsSearchUrl } from "@kompose/state/locations";
import { buildGoogleMeetConferenceData } from "@kompose/state/meeting";
import type { EventSaveChanges } from "@kompose/state/recurrence-scope-options";
import {
  chosenScope,
  eventSaveDescription,
  eventSaveDisabledScopes,
  RECURRENCE_SCOPE_OPTIONS,
  SCOPE_DIALOG_COPY,
} from "@kompose/state/recurrence-scope-options";
import { savedSeriesRecurrence } from "@kompose/state/series-edit";
import type { TagOption } from "@kompose/task-parser/parser";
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
import type { ReactElement, ReactNode, TransitionStartFunction } from "react";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  useTransition,
} from "react";
import { flushSync } from "react-dom";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import { EditorFooter } from "@/components/editor-line";
import { RecurrenceEditor } from "@/components/recurrence-editor";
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
import { useMagicTask } from "@/lib/use-magic-task";
import { cn } from "@/lib/utils";
import type {
  CalendarCreateFormInterop,
  CalendarCreateSharedFields,
} from "../event-creation/create-form-shared";
import { useShowNewItem } from "../event-creation/create-form-shared";
import {
  DEFAULT_EVENT_DURATION_MINUTES,
  useEventCreation,
} from "../event-creation/use-event-creation";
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
import {
  changedFields,
  editsAfterTaskTab,
  readEventForm,
} from "./event-title-reading";
import { recurringDeleteAtom } from "./recurring-delete-dialog";

interface EventEditPopoverProps {
  accountId: string;
  calendarId: string;
  children: ReactElement;
  end: Date;
  event: GoogleEvent;
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
  /** Null when it can be edited. */
  readOnlyReason: string | null;
  start: Date;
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
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const setOpen = controlledOnOpenChange ?? setOwnOpen;

  const { createEvent, deleteEvent } = useGoogleEventMutations();
  const [recurringDelete, setRecurringDelete] = useAtom(recurringDeleteAtom);
  const [simpleDeleteOpen, setSimpleDeleteOpen] = useState(false);
  const isAskingDelete = simpleDeleteOpen || recurringDelete?.open === true;

  // The editor stays open ("Saving…") until a save succeeds, so a failed
  // save keeps the edits. Escape and outside clicks wait too.
  const [isSaving, startSaving] = useTransition();
  const trigger = useRef<HTMLButtonElement>(null);
  const resizeRequested = useRef(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const place = useEditorPlace(open, trigger);
  const cancel = () => {
    if (!isSaving) {
      setOpen(false);
    }
  };

  /** To the editor, unless the block's menu asked. */
  const focusAfterDeleteQuestion = (e: Event) =>
    returnFocus(e, contentRef.current ?? trigger.current);

  // Asks over the editor, which Cancel goes back to with the edits.
  const askDelete = () => {
    if (!(event.recurringEventId || event.recurrence?.length)) {
      setSimpleDeleteOpen(true);
      return;
    }
    // Asked outside this block, which a delete takes off the calendar.
    setRecurringDelete((before) => ({
      id: (before?.id ?? 0) + 1,
      open: true,
      target: {
        accountId,
        calendarId,
        defaultScope: event.recurringEventId ? "this" : "all",
        event,
        onCloseAutoFocus: focusAfterDeleteQuestion,
        onDelete: () => setOpen(false),
      },
    }));
  };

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
        {controlledOpen === undefined ? (
          <BlockMenuTrigger
            actions={
              readOnlyReason === null
                ? {
                    event,
                    delete: askDelete,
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
                : undefined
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
          align="start"
          className="max-h-(--radix-popover-content-available-height) w-[420px] max-w-[calc(100vw-1rem)] space-y-3 overflow-y-auto p-4"
          // Fits the space Radix measured and the window's width, scrolling
          // long notes rather than running off screen.
          collisionPadding={8}
          data-editor={readOnlyReason === null ? "" : undefined}
          onCloseAutoFocus={(e) => returnFocus(e, trigger.current)}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            cancel();
          }}
          // A question over the editor, its own or a drop's, takes the focus.
          onInteractOutside={(e) => {
            e.preventDefault();
            if (!(e.target as Element).closest('[role="alertdialog"]')) {
              cancel();
            }
          }}
          // Focus goes to the editor itself rather than its title (selected, a
          // keystroke would replace it): Tab starts inside, and the calendar's
          // shortcuts stay out of the dialog.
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
          {readOnlyReason === null ? (
            <EventEditForm
              accountId={accountId}
              calendarId={calendarId}
              end={end}
              event={event}
              isAskingDelete={isAskingDelete}
              isSaving={isSaving}
              key={event.id}
              onCancel={cancel}
              onDelete={askDelete}
              onSaved={() => setOpen(false)}
              start={start}
              startSaving={startSaving}
            />
          ) : (
            <ReadOnlyEventDetails
              accountId={accountId}
              calendarId={calendarId}
              event={event}
              onClose={cancel}
              reason={readOnlyReason}
            />
          )}
        </PopoverContent>
      </Popover>

      <AlertDialog onOpenChange={setSimpleDeleteOpen} open={simpleDeleteOpen}>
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
              onClick={() => {
                setOpen(false);
                deleteEvent.mutate({
                  accountId,
                  calendarId,
                  eventId: event.id,
                  scope: "this",
                });
              }}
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

/** What the form shows of an event, or of the slot for a new one. */
function eventFormValues({
  accountId,
  calendarId,
  end,
  event,
  recurrence = [],
  start,
}: Pick<EventEditPopoverProps, "accountId" | "calendarId" | "end" | "start"> & {
  event?: GoogleEvent;
  recurrence?: string[];
}): EventFormValues {
  const shared = {
    colorId: event?.colorId,
    conferenceData: event?.conferenceData,
    description: event?.description ?? "",
    location: event?.location ?? "",
    recurrence,
    selectedAccountId: accountId,
    selectedCalendarId: calendarId,
    summary: event?.summary ?? "",
  };
  if (event?.start.date && event.end.date) {
    // The dates as Google has them: new Date("2026-11-12") is UTC midnight,
    // the day before west of UTC, and saving would move the event there.
    return {
      ...shared,
      allDay: true,
      // Google's all-day end is the day after the last one.
      endDate: temporalToPickerDate(
        Temporal.PlainDate.from(event.end.date).subtract({ days: 1 })
      ),
      // Made timed, it starts at 9 to 10 AM, as on the phone.
      endTime: "10:00",
      startDate: temporalToPickerDate(
        Temporal.PlainDate.from(event.start.date)
      ),
      startTime: "09:00",
    };
  }
  const day = (date: Date) => temporalToPickerDate(pickerDateToTemporal(date));
  const moment = (date: Date) =>
    Temporal.Instant.fromEpochMilliseconds(date.getTime())
      .toZonedDateTimeISO(Temporal.Now.timeZoneId())
      .toString();
  return {
    ...shared,
    allDay: false,
    endDate: day(end),
    endMoment: moment(end),
    endTime: formatTimeString(end),
    startDate: day(start),
    startMoment: moment(start),
    startTime: formatTimeString(start),
  };
}

function EventEditForm({
  accountId,
  calendarId,
  end,
  event,
  isAskingDelete,
  isSaving,
  onCancel,
  onDelete,
  onSaved,
  start,
  startSaving,
}: Pick<EventEditPopoverProps, "accountId" | "calendarId" | "end" | "start"> & {
  event: GoogleEvent;
  /** The question is open over the editor, which then takes no shortcuts. */
  isAskingDelete: boolean;
  /** The fields are read-only and Save says "Saving…". */
  isSaving: boolean;
  onCancel: () => void;
  onDelete: () => void;
  onSaved: () => void;
  startSaving: TransitionStartFunction;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const { updateEvent } = useGoogleEventMutations();
  const moveEvent = useMoveGoogleEventMutation();
  // An occurrence's repeat is its series'.
  const series = useRecurringEventMaster({
    accountId,
    calendarId,
    enabled: true,
    event,
  });
  const savedRecurrence = savedSeriesRecurrence(event, series.data?.recurrence);
  const isRecurring = isRecurringGoogleEvent({
    event,
    masterRecurrence: series.data?.recurrence,
  });
  const saved = eventFormValues({
    accountId,
    calendarId,
    end,
    event,
    recurrence: savedRecurrence,
    start,
  });
  // Only what's changed here. The other fields show the event as it is now.
  const [edits, setEdits] = useState<Partial<EventFormValues>>({});
  const values = { ...saved, ...edits };
  const { selectedCalendarId, ...changed } = changedFields(saved, values);
  const isChanged = Object.keys(changed).length > 0;
  useKeepGridLayout(onCancel, isChanged || selectedCalendarId !== undefined);

  // Where the repeat's days count.
  const seriesTimeZone = event.start.timeZone ?? timeZone;
  const blockedReason = formBlockedReason(
    values,
    savedRecurrence,
    seriesTimeZone
  );
  const patternChanged = repeatChanged({
    edited: "recurrence" in edits,
    recurrence: values.recurrence,
    source: savedRecurrence,
  });
  const calendarTimeZone =
    calendars.find(
      (c) =>
        c.accountId === accountId && c.calendar.id === values.selectedCalendarId
    )?.calendar.timeZone ?? timeZone;
  const times = buildTemporalPayload(
    values,
    isRecurring || values.recurrence.length > 0 ? calendarTimeZone : undefined
  );
  const edited: GoogleEvent = {
    ...event,
    colorId: values.colorId,
    conferenceData: values.conferenceData ?? undefined,
    description: values.description,
    end: withEditedTime(event.end, times.end),
    location: values.location,
    recurrence: patternChanged ? values.recurrence : undefined,
    start: withEditedTime(event.start, times.start),
    summary: values.summary.trim(),
  };

  const [isAskingScope, setIsAskingScope] = useState(false);
  /** The user's own pick; null until they pick. */
  const [pickedScope, setPickedScope] = useState<RecurrenceScope | null>(null);
  const { dateMoved } = saveFacts({ edited, event, timeZone });
  const scopeChanges: EventSaveChanges = {
    calendarMoved: selectedCalendarId !== undefined,
    dateMoved,
    othersMeeting: isOthersMeeting(event),
    patternChanged,
    seriesRuleFailed: series.ruleFailed,
    seriesRuleLoaded: Boolean(event.recurrence?.length || series.ruleReady),
  };
  const disabledScopes = eventSaveDisabledScopes(scopeChanges);
  let defaultScope: RecurrenceScope = "all";
  if (event.recurringEventId && !selectedCalendarId) {
    defaultScope = patternChanged ? "following" : "this";
  }
  const scope = chosenScope(pickedScope, defaultScope, disabledScopes);

  // Not in the `try`: React Compiler skips a component that has it there.
  const moveFailureMessage = isChanged
    ? SAVED_NOT_MOVED_MESSAGE
    : SAVE_FAILURE_MESSAGE;
  /** Write the edits, then the calendar move, both with `scope`. */
  const write = (recurrenceScope: RecurrenceScope) =>
    startSaving(async () => {
      try {
        if (isChanged) {
          await updateEvent.mutateAsync({
            accountId,
            calendarId,
            // Leave unchanged occurrence details out of series updates.
            event: eventForScope({
              edited,
              occurrence: event,
              scope: recurrenceScope,
            }),
            eventId: event.id,
            failureMessage: SAVE_FAILURE_MESSAGE,
            optimistic: false,
            recurrenceScope,
          });
        }
        if (selectedCalendarId) {
          await moveEvent.mutateAsync({
            accountId,
            calendarId,
            destinationCalendarId: selectedCalendarId,
            eventId: event.id,
            failureMessage: moveFailureMessage,
            scope: recurrenceScope,
          });
        }
        onSaved();
      } catch {
        // The mutation reports the failure; keep the editor and its draft.
      }
    });

  const save = () => {
    // The form says why it's blocked.
    if (isSaving || blockedReason) {
      return;
    }
    if (!(isChanged || selectedCalendarId)) {
      onSaved();
    } else if (isRecurring) {
      // Over the editor, which stays open: Cancel goes back to the edits.
      setPickedScope(null);
      setIsAskingScope(true);
    } else {
      write("this");
    }
  };

  const formRef = useRef<HTMLFormElement>(null);
  // Not behind a question over the editor, where Cmd+Enter would re-ask and
  // drop the choice made in it.
  const takesKeys = !(isAskingDelete || isAskingScope);
  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      formRef.current?.requestSubmit();
    },
    { enabled: takesKeys, enableOnFormTags: true }
  );
  // Backspace is the Mac's delete key.
  useHotkeys(
    "backspace, delete",
    (e) => {
      const target = e.target as HTMLElement;
      // A refused save can leave this one open under the next.
      if (
        target.closest("[data-editor]")?.contains(formRef.current) &&
        !target.closest("input, textarea")
      ) {
        e.preventDefault();
        onDelete();
      }
    },
    { enabled: takesKeys && !isSaving }
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      ref={formRef}
    >
      <fieldset className="min-w-0 space-y-3" disabled={isSaving}>
        <EventFields
          blockedReason={blockedReason}
          event={event}
          isSaving={isSaving}
          onAddMeeting={() => {
            // Google makes the meeting on a save.
            flushSync(() =>
              setEdits((current) => ({
                ...current,
                conferenceData: buildGoogleMeetConferenceData(),
              }))
            );
            formRef.current?.requestSubmit();
          }}
          onChange={(fields) =>
            setEdits((current) => ({ ...current, ...fields }))
          }
          savedRecurrence={savedRecurrence}
          series={series}
          seriesTimeZone={seriesTimeZone}
          values={values}
        >
          <EventGuests
            accountId={accountId}
            calendarId={calendarId}
            event={event}
          />
        </EventFields>
        <EventFormActionRow
          onCancel={onCancel}
          onDelete={onDelete}
          onSave={save}
          saveDisabled={blockedReason !== null}
          saving={isSaving}
        />
      </fieldset>
      <RecurrenceScopeDialog
        // Says why each scope that's off is.
        description={eventSaveDescription(scopeChanges)}
        disabledScopes={disabledScopes}
        onConfirm={() => write(scope)}
        onOpenChange={setIsAskingScope}
        onRetry={series.ruleFailed ? series.retry : undefined}
        onValueChange={setPickedScope}
        open={isAskingScope}
        options={RECURRENCE_SCOPE_OPTIONS}
        // The same line a drop on the grid shows, when its times change.
        subject={
          changed.startDate ||
          changed.startTime ||
          changed.endDate ||
          changed.endTime ||
          changed.allDay !== undefined
            ? eventScopeSubject(edited, dateMoved, timeZone)
            : undefined
        }
        title={SCOPE_DIALOG_COPY.saveEvent.title}
        value={scope}
      />
    </form>
  );
}

/** No task tags. "#work" stays in the event name. */
const NO_TAGS: TagOption[] = [];

/** A new event, in the calendar's create popover. */
export function EventCreateForm({
  accountId,
  calendarId,
  createInteropRef,
  end,
  onCancel,
  showsNewItem,
  start,
}: Pick<EventEditPopoverProps, "accountId" | "calendarId" | "end" | "start"> & {
  createInteropRef: React.Ref<CalendarCreateFormInterop>;
  onCancel: () => void;
  /** Draws the event it would make in the days. False behind another tab. */
  showsNewItem: boolean;
}) {
  const { actions, isSaving, startSaving } = useEventCreation();
  const { createEvent } = useGoogleEventMutations();
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const now = useAtomValue(nowZonedDateTimeAtom);
  const [base, setBase] = useState(() =>
    eventFormValues({ accountId, calendarId, end, start })
  );
  const [edits, setEdits] = useState<Partial<EventFormValues>>({});
  const text = (edits.summary ?? base.summary).trim();
  const { parse, resolve } = useMagicTask(text, NO_TAGS);
  const { title, values } = readEventForm({
    base,
    edits,
    now,
    read: parse.task,
  });
  // A capital letter alone isn't worth showing.
  const readTitle =
    title && title.toLowerCase() !== parse.task?.text.toLowerCase()
      ? title
      : null;
  const blockedReason = formBlockedReason(values, [], now.timeZoneId);
  const calendarTimeZone = calendars.find(
    (c) =>
      c.accountId === values.selectedAccountId &&
      c.calendar.id === values.selectedCalendarId
  )?.calendar.timeZone;

  const minutes = pickerDateToTemporal(values.startDate)
    .toPlainDateTime(values.startTime)
    .until(pickerDateToTemporal(values.endDate).toPlainDateTime(values.endTime))
    .total("minutes");
  const shared = {
    description: values.description,
    durationMinutes: minutes > 0 ? minutes : DEFAULT_EVENT_DURATION_MINUTES,
    startDate: values.startDate,
    startTime: values.startTime,
    title: values.summary,
  };
  useShowNewItem(showsNewItem, {
    ...shared,
    startTime: values.allDay ? "" : values.startTime,
    title: readTitle ?? values.summary,
  });
  // The values handed to the Task tab: a reading that lands while it's open
  // isn't what the Task tab hands back.
  const handedToTask = useRef<EventFormValues | null>(null);
  useImperativeHandle(createInteropRef, () => ({
    applySharedFields(fields: CalendarCreateSharedFields) {
      const startDate = fields.startDate ?? base.startDate;
      const startTime = fields.startTime || base.startTime;
      const nextEnd = pickerDateToTemporal(startDate)
        .toPlainDateTime(startTime)
        .add({ minutes: fields.durationMinutes });
      const next: EventFormValues = {
        allDay: false,
        description: fields.description,
        endDate: temporalToPickerDate(nextEnd.toPlainDate()),
        endTime: nextEnd.toPlainTime().toString({ smallestUnit: "minute" }),
        location: "",
        recurrence: [],
        selectedAccountId: values.selectedAccountId,
        selectedCalendarId: values.selectedCalendarId,
        startDate,
        startTime,
        summary: fields.title,
      };
      setBase(next);
      setEdits(editsAfterTaskTab(edits, handedToTask.current ?? values, next));
    },
    getSharedFields() {
      handedToTask.current = values;
      return shared;
    },
  }));

  const write = async () => {
    // Save can beat the reading of the title just typed, but doesn't wait
    // for the model's first download.
    const read = parse.status === "reading" ? await resolve() : parse.task;
    const final = readEventForm({ base, edits, now, read });
    const summary = (final.title ?? text).trim();
    // The form says why it's blocked.
    if (formBlockedReason(final.values, [], now.timeZoneId)) {
      return;
    }
    if (!summary) {
      actions.closePopover();
      return;
    }
    const repeats = final.values.recurrence.length > 0;
    const event = {
      ...buildTemporalPayload(
        final.values,
        repeats ? calendarTimeZone : undefined
      ),
      colorId: final.values.colorId,
      conferenceData: final.values.conferenceData ?? undefined,
      description: final.values.description.trim() || undefined,
      location: final.values.location.trim() || undefined,
      recurrence: repeats ? final.values.recurrence : undefined,
      summary,
    };
    try {
      await createEvent.mutateAsync({
        accountId: values.selectedAccountId,
        calendarId: values.selectedCalendarId,
        event,
        failureMessage: EVENT_CREATE_FAILURE_MESSAGE,
      });
      actions.closePopover();
    } catch {
      // The mutation reports the failure; keep the draft.
    }
  };
  const save = () => {
    if (!isSaving) {
      startSaving(write);
    }
  };

  const formRef = useRef<HTMLFormElement>(null);
  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      formRef.current?.requestSubmit();
    },
    { enabled: showsNewItem, enableOnFormTags: true }
  );

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      ref={formRef}
    >
      <div className="min-h-0 overflow-y-auto p-4">
        <EventFields
          blockedReason={blockedReason}
          isSaving={isSaving}
          onAddMeeting={() =>
            setEdits((current) => ({
              ...current,
              conferenceData: buildGoogleMeetConferenceData(),
            }))
          }
          onChange={(fields) =>
            setEdits((current) => mergeEventEdits(current, fields))
          }
          readTitle={readTitle}
          savedRecurrence={[]}
          seriesTimeZone={now.timeZoneId}
          values={values}
        />
      </div>
      <EditorFooter
        onCancel={onCancel}
        onSave={save}
        saveLabel={isSaving ? "Saving…" : "Add"}
      />
    </form>
  );
}

/** What both forms show, from the color to the guests. */
function EventFields({
  blockedReason,
  children,
  event,
  isSaving,
  onAddMeeting,
  onChange,
  readTitle = null,
  savedRecurrence,
  series,
  seriesTimeZone,
  values,
}: {
  /** Why the times can't be saved, under them. */
  blockedReason: string | null;
  /** After them: the guests. */
  children?: ReactNode;
  /** None for a new one. */
  event?: GoogleEvent;
  isSaving: boolean;
  onAddMeeting: () => void;
  onChange: (changed: Partial<EventFormValues>) => void;
  /** What a new one is saved as, when a part of its title was read as a time. */
  readTitle?: string | null;
  savedRecurrence: string[];
  series?: ReturnType<typeof useRecurringEventMaster>;
  /** Where the repeat's days count. */
  seriesTimeZone: string;
  values: EventFormValues;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(values.selectedAccountId)
  );
  const calendar = calendars.find(
    (c) =>
      c.accountId === values.selectedAccountId &&
      c.calendar.id === values.selectedCalendarId
  );
  const startDay = eventStartDay(
    buildTemporalPayload(values).start,
    seriesTimeZone
  );
  const move = (next: {
    date?: Temporal.PlainDate;
    time?: Temporal.PlainTime;
  }) =>
    onChange(
      changedFields(values, {
        ...values,
        ...moveEventFormStart(values, next, timeZone),
      })
    );

  return (
    <>
      <EventColorAndTitleRow
        calendarFallbackColor={pastelizeColor(
          calendar?.calendar.backgroundColor
        )}
        colorEntries={Object.entries(palette?.event ?? {})}
        isCreateMode={!event}
        onSelectColor={(colorId) => onChange({ colorId })}
        onSummaryChange={(summary) => onChange({ summary })}
        readTitle={readTitle}
        selectedColorId={values.colorId}
        summary={values.summary}
      />
      <Textarea
        onChange={(e) => onChange({ description: e.target.value })}
        placeholder="Add details..."
        value={values.description}
      />
      <Separator />
      <EventAllDayAndRecurrenceRow
        allDay={values.allDay}
        calendarOptions={calendars
          .filter(
            (c) =>
              canWriteCalendar(c.calendar.accessRole) &&
              // Google can't move an event to another account.
              (!event || c.accountId === values.selectedAccountId)
          )
          .map((c) => ({
            accountId: c.accountId,
            calendarId: c.calendar.id,
            color: pastelizeColor(c.calendar.backgroundColor),
            label: c.calendar.summary ?? "Calendar",
          }))}
        calendarValue={`${values.selectedAccountId}::${values.selectedCalendarId}`}
        hasSavedRule={savedRecurrence.length > 0}
        onCalendarChange={(selectedAccountId, selectedCalendarId) =>
          onChange({ selectedAccountId, selectedCalendarId })
        }
        // Keep recurrence lines the repeat editor does not edit.
        onRecurrenceChange={(rule) =>
          onChange({
            recurrence: setPrimaryRecurrenceRule(values.recurrence, rule),
          })
        }
        onToggleAllDay={() => onChange({ allDay: !values.allDay })}
        recurrenceRule={getPrimaryRecurrenceRule(values.recurrence)}
        seriesMaster={series}
        seriesTimeZone={seriesTimeZone}
        startDay={startDay}
      />
      <div className="grid grid-cols-2 gap-2">
        <DayButton
          day={values.startDate}
          onPick={(day) => move({ date: pickerDateToTemporal(day) })}
        />
        <DayButton
          day={values.endDate}
          first={values.startDate}
          onPick={(endDate) => onChange({ endDate })}
        />
      </div>
      {values.allDay ? null : (
        <div className="grid grid-cols-2 gap-2">
          <TimePicker
            onChange={(time) => move({ time: Temporal.PlainTime.from(time) })}
            value={values.startTime}
          />
          <TimePicker
            after={values.startTime}
            id="event-end-time"
            onChange={(endTime) =>
              onChange(
                changedFields(values, {
                  ...values,
                  endDate: endDateFor(values, endTime),
                  endTime,
                })
              )
            }
            value={values.endTime}
          />
        </div>
      )}
      {blockedReason ? (
        <p className="text-destructive text-xs" role="alert">
          {blockedReason}
        </p>
      ) : null}
      <MeetingSection
        isConferencePending={Boolean(values.conferenceData?.createRequest)}
        meetingLink={extractMeetingLink({ ...event, ...values })}
        onCreateMeeting={onAddMeeting}
      />
      <EventLocation
        isSaving={isSaving}
        location={values.location}
        onChange={(location) => onChange({ location })}
      />
      {children}
    </>
  );
}

function DayButton({
  day,
  first,
  onPick,
}: {
  day: Date;
  /** An end's start: none before it. */
  first?: Date;
  onPick: (day: Date) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          className="justify-start gap-2 text-left text-xs font-medium"
          type="button"
          variant="outline"
        >
          <CalendarIcon className="size-4" />
          {formatPlainDate(pickerDateToTemporal(day), {
            day: "numeric",
            month: "short",
          })}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          // Opens on the event's month, not today's.
          defaultMonth={day}
          disabled={first && { before: first }}
          mode="single"
          onSelect={onPick}
          required
          selected={day}
        />
      </PopoverContent>
    </Popover>
  );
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
  onCalendarChange: (accountId: string, calendarId: string) => void;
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
      <Select
        onValueChange={(value) => {
          const picked = calendarOptions.find(
            (c) => `${c.accountId}::${c.calendarId}` === value
          );
          if (picked) {
            onCalendarChange(picked.accountId, picked.calendarId);
          }
        }}
        value={calendarValue}
      >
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

function EventLocation({
  isSaving,
  location,
  onChange,
}: {
  isSaving: boolean;
  location: string;
  onChange: (location: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  // What was last typed there, not a saved or picked place: opening an event
  // or picking a place asks for no search.
  const [typed, setTyped] = useState("");
  const { canSearch, results: search } = useLocationSearch(typed);
  const suggestions = search.data ?? [];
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
        onOpenChange={setIsOpen}
        onValueChange={(value, { reason }) => {
          // Base UI empties the box on Escape. Here Escape leaves the editor.
          if (reason === "escape-key") {
            return;
          }
          onChange(value);
          setIsOpen(reason === "input-change");
          if (reason !== "item-press") {
            setTyped(value);
          }
        }}
        // Closed while a save runs: its suggestions are outside the fieldset.
        open={isOpen && !isSaving && canSearch}
        openOnInputClick
        value={location}
      >
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <ComboboxInput
              className="w-full"
              id={locationId}
              label="location"
              onFocus={() => setIsOpen(true)}
              placeholder="Where?"
              showClear={Boolean(location)}
            />
          </div>
          {location.trim() ? (
            <Button asChild size="icon" type="button" variant="outline">
              <a
                href={getMapsSearchUrl(location.trim())}
                rel="noreferrer"
                target="_blank"
              >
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
              {/* Pending too: the search starts a moment after the first letters. */}
              {search.isPending || search.isFetching
                ? "Searching…"
                : "No matches found."}
            </ComboboxEmpty>
          </ComboboxList>
        </ComboboxContent>
      </Autocomplete>
    </div>
  );
}

function EventGuests({
  accountId,
  calendarId,
  event,
}: Pick<EventEditPopoverProps, "accountId" | "calendarId" | "event">) {
  const ownCalendar =
    useAtomValue(googleCalendarsDataAtom).find(
      (c) => c.accountId === accountId && c.calendar.id === calendarId
    )?.calendar.accessRole === "owner";
  const people = eventPeople(event.attendees);
  if (!people.length) {
    return null;
  }
  const answer = invitationAnswer(event, ownCalendar);
  const organizer = event.organizer?.displayName ?? event.organizer?.email;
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
  accountId,
  calendarId,
  event,
  onClose,
  reason,
}: Pick<EventEditPopoverProps, "accountId" | "calendarId" | "event"> & {
  onClose: () => void;
  reason: string;
}) {
  useKeepGridLayout(onClose);
  const timeZone = useAtomValue(timezoneAtom);
  const calendar = useAtomValue(googleCalendarsDataAtom).find(
    (c) => c.accountId === accountId && c.calendar.id === calendarId
  )?.calendar;
  const series = useRecurringEventMaster({
    accountId,
    calendarId,
    enabled: true,
    event,
  });
  const seriesTimeZone = event.start.timeZone ?? timeZone;
  const repeats = describeEventRecurrence({
    eventType: event.eventType,
    recurringEventId: event.recurringEventId,
    rules: savedSeriesRecurrence(event, series.data?.recurrence),
    start: eventStartDay(event.start, seriesTimeZone) ?? undefined,
    timeZone: seriesTimeZone,
  });
  // Google keeps birthdays on the primary calendar; name what they are.
  const calendarName =
    event.eventType === "birthday" ? "Birthdays" : calendar?.summary;
  const meetingLink = extractMeetingLink(event);
  const place = event.location?.trim();
  const notes = event.description?.trim();
  return (
    <div className="space-y-3 text-sm">
      <div className="bg-muted/40 flex items-start gap-2 rounded-md border px-3 py-2 text-xs">
        <Lock className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
        <p className="text-muted-foreground">{reason}</p>
      </div>
      <div className="space-y-1">
        <p className="text-base font-medium">{eventTitle(event)}</p>
        <p className="text-muted-foreground">{eventWhen(event, timeZone)}</p>
        {repeats ? <p className="text-muted-foreground">{repeats}</p> : null}
        {calendarName ? (
          <p className="text-muted-foreground flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{
                backgroundColor: calendar?.backgroundColor ?? "currentColor",
              }}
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
      {place ? (
        <p className="flex items-start gap-1.5">
          <MapPin className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
          <a
            className="underline underline-offset-2"
            href={getMapsSearchUrl(place)}
            rel="noreferrer"
            target="_blank"
          >
            {place}
          </a>
        </p>
      ) : null}
      <EventGuests
        accountId={accountId}
        calendarId={calendarId}
        event={event}
      />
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

function EventFormActionRow({
  saveDisabled,
  saving,
  onDelete,
  onCancel,
  onSave,
}: {
  saveDisabled: boolean;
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
