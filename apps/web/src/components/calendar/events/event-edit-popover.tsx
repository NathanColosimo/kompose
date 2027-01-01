import {
  pastelizeColor,
  resolveGoogleEventColors,
} from "@kompose/google-cal/colors";
import type { EventGuest } from "@kompose/google-cal/event-guests";
import {
  eventPeople,
  eventReply,
  guestAnswer,
  isInvitation,
  isOthersMeeting,
} from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import type { MeetingLink } from "@kompose/google-cal/meeting";
import { eventLinks } from "@kompose/google-cal/meeting";
import type {
  Event as GoogleEvent,
  RecurrenceScope,
} from "@kompose/google-cal/schema";
import {
  nowZonedDateTimeAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import { googleCalendarsDataAtom } from "@kompose/state/atoms/google-data";
import { mergeEventEdits } from "@kompose/state/event-reading";
import {
  describeEventRecurrence,
  monthlyDayOptions,
} from "@kompose/state/event-recurrence-words";
import { canWriteCalendar } from "@kompose/state/google-event-editability";
import {
  buildGoogleEventRecurrenceRule,
  getPrimaryRecurrenceRule,
  isRecurringGoogleEvent,
  parseGoogleEventRecurrenceRule,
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
import { formatClockTime, formatDayLabel } from "@kompose/state/temporal-utils";
import type { ParsedTask, TagOption } from "@kompose/task-parser/parser";
import { useAtom, useAtomValue } from "jotai";
import {
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  Lock,
  Mail,
  MapPin,
  Palette,
  Plus,
  Repeat,
  TextAlignStart,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import type {
  ComponentProps,
  ReactElement,
  ReactNode,
  Ref,
  TransitionStartFunction,
} from "react";
import {
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  useTransition,
} from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { useKeepGridLayout } from "@/components/calendar/time-grid/grid-edit";
import {
  EDITOR_ASIDE,
  EDITOR_BODY,
  EDITOR_FIELD,
  EditorFold,
  EditorFooter,
  EditorLine,
  EditorTitle,
  EditorValue,
  HUNG,
  focusEditor,
  pasteOneLine,
  rowsOf,
  saveOnEnter,
  useLineOrWord,
} from "@/components/editor-line";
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
import {
  Autocomplete,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { DatePicker } from "@/components/ui/date-picker";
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
import { useEditorPlace } from "@/hooks/use-editor-place";
import { useSaveKey } from "@/hooks/use-save-key";
import {
  isInCommandBar,
  isInQuestion,
  returnFocus,
} from "@/lib/popover-trigger";
import {
  formatTimeString,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { useMagicTask } from "@/lib/use-magic-task";
import { cn } from "@/lib/utils";
import { leaveOnPick } from "@/state/command-bar";
import type {
  CalendarCreateFormInterop,
  CalendarCreateHandover,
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
import { changedFields, readEventForm } from "./event-title-reading";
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
          aria-label={eventTitle(event)}
          className="max-h-(--radix-popover-content-available-height) w-[400px] max-w-[calc(100vw-16px)] gap-0 p-0"
          collisionPadding={8}
          data-editor={readOnlyReason === null ? "" : undefined}
          onCloseAutoFocus={(e) => returnFocus(e, trigger.current)}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            cancel();
          }}
          // A question over the editor, its own or a drop's, takes the focus.
          // So does the command bar, under which the edits are kept.
          onInteractOutside={(e) => {
            e.preventDefault();
            if (
              !(
                isInQuestion(e.target) ||
                (readOnlyReason === null && isInCommandBar(e.target))
              )
            ) {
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
              This can't be undone.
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

const dayOf = (date: Date) => temporalToPickerDate(pickerDateToTemporal(date));

const momentOf = (date: Date) =>
  Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(Temporal.Now.timeZoneId())
    .toString();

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
  return {
    ...shared,
    allDay: false,
    endDate: dayOf(end),
    endMoment: momentOf(end),
    endTime: formatTimeString(end),
    startDate: dayOf(start),
    startMoment: momentOf(start),
    startTime: formatTimeString(start),
  };
}

/** The fields that say when it is. */
const TIME_FIELDS = [
  "allDay",
  "endDate",
  "endTime",
  "startDate",
  "startTime",
] as const satisfies (keyof EventFormValues)[];

const selectedCalendar = (
  calendars: CalendarWithSource[],
  { selectedAccountId, selectedCalendarId }: EventFormValues
) =>
  calendars.find(
    ({ accountId, calendar }) =>
      accountId === selectedAccountId && calendar.id === selectedCalendarId
  )?.calendar;

function defaultSaveScope(
  { recurringEventId }: GoogleEvent,
  { calendarMoved, patternChanged }: EventSaveChanges
): RecurrenceScope {
  // Only a whole series can move to another calendar.
  if (!recurringEventId || calendarMoved) {
    return "all";
  }
  return patternChanged ? "following" : "this";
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
  const now = useAtomValue(nowZonedDateTimeAtom);
  const timeZone = now.timeZoneId;
  const calendars = useAtomValue(googleCalendarsDataAtom);
  useEffect(() => leaveOnPick(onCancel));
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
  const hasEdits = isChanged || selectedCalendarId !== undefined;
  useKeepGridLayout(onCancel, hasEdits);
  // One dark button: Join near the time, until there's something to save.
  const joinLeads = !hasEdits && isCallNow(event, now);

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
    selectedCalendar(calendars, values)?.timeZone ?? timeZone;
  const times = buildTemporalPayload(
    values,
    isRecurring || values.recurrence.length > 0 ? calendarTimeZone : undefined
  );
  const edited: GoogleEvent = {
    ...event,
    colorId: values.colorId,
    conferenceData: values.conferenceData,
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
  const scope = chosenScope(
    pickedScope,
    defaultSaveScope(event, scopeChanges),
    disabledScopes
  );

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
    if (!hasEdits) {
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
  const takesKeys = !(isAskingDelete || isAskingScope || isSaving);
  useSaveKey(formRef, takesKeys);
  // Backspace is the Mac's delete key.
  useHotkeys(
    "backspace, delete",
    (e) => {
      const { target } = e;
      // A refused save can leave this one open under the next.
      if (
        target instanceof Element &&
        target.closest("[data-editor]")?.contains(formRef.current) &&
        !target.closest("input, textarea")
      ) {
        e.preventDefault();
        onDelete();
      }
    },
    { enabled: takesKeys }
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
      {/* No box of its own: it wouldn't hand the window's height down. */}
      <fieldset className="contents" disabled={isSaving}>
        <div className={EDITOR_BODY}>
          <EventFields
            blockedReason={blockedReason}
            event={event}
            isSaving={isSaving}
            joinLeads={joinLeads}
            onChange={(fields) =>
              setEdits((current) => ({ ...current, ...fields }))
            }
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
        </div>
        <EditorFooter
          onCancel={onCancel}
          saveDisabled={blockedReason !== null}
          saveLabel={isSaving ? "Saving…" : "Save"}
          saveVariant={joinLeads ? "outline" : undefined}
        >
          <Button
            aria-label="Delete event"
            className="text-muted-foreground hover:text-destructive -ml-1.5"
            onClick={onDelete}
            size="icon"
            title="Delete"
            type="button"
            variant="ghost"
          >
            <Trash2 />
          </Button>
        </EditorFooter>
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
          TIME_FIELDS.some((field) => field in changed)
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
  // From the Task tab, which has a length where this form has an end. So the
  // end goes along when the title then moves the start.
  const [lengthByHand, setLengthByHand] = useState<number | null>(null);
  const text = (edits.summary ?? base.summary).trim();
  const { parse, resolve } = useMagicTask(text, NO_TAGS);
  const readForm = (read: ParsedTask | null) =>
    readEventForm({ base, edits, lengthByHand, now, read });
  const { title, values } = readForm(parse.task);
  // A capital letter alone isn't worth showing.
  const readTitle =
    title && title.toLowerCase() !== parse.task?.text.toLowerCase()
      ? title
      : null;
  const titleNoteId = useId();
  const blockedReason = formBlockedReason(values, [], now.timeZoneId);
  const calendarTimeZone = selectedCalendar(calendars, values)?.timeZone;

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
  useImperativeHandle(createInteropRef, () => ({
    applySharedFields({ setByHand, ...fields }: CalendarCreateHandover) {
      const startDate = fields.startDate ?? base.startDate;
      const startTime = fields.startTime || base.startTime;
      const nextEnd = pickerDateToTemporal(startDate)
        .toPlainDateTime(startTime)
        .add({ minutes: fields.durationMinutes });
      setBase({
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
      });
      setEdits({
        ...(setByHand.startDate && { startDate }),
        ...(setByHand.startTime && { startTime }),
      });
      setLengthByHand(
        setByHand.durationMinutes ? fields.durationMinutes : null
      );
    },
    getSharedFields: () => ({
      ...shared,
      setByHand: {
        durationMinutes: Boolean(
          lengthByHand || edits.endDate || edits.endTime
        ),
        startDate: Boolean(edits.startDate),
        startTime: Boolean(edits.startTime),
      },
    }),
  }));

  const write = async () => {
    // Save can beat the reading of the title just typed, but doesn't wait
    // for the model's first download.
    const read = parse.status === "reading" ? await resolve() : parse.task;
    const final = readForm(read);
    const summary = (final.title ?? text).trim();
    // The form says why it's blocked.
    if (!summary || formBlockedReason(final.values, [], now.timeZoneId)) {
      return;
    }
    const repeats = final.values.recurrence.length > 0;
    const event = {
      ...buildTemporalPayload(
        final.values,
        repeats ? calendarTimeZone : undefined
      ),
      colorId: final.values.colorId,
      conferenceData: final.values.conferenceData,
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
  useSaveKey(formRef, showsNewItem);

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      ref={formRef}
    >
      <div className={EDITOR_BODY}>
        <EventFields
          blockedReason={blockedReason}
          isSaving={isSaving}
          onChange={(fields) =>
            setEdits((current) => mergeEventEdits(current, fields))
          }
          seriesTimeZone={now.timeZoneId}
          titleNoteId={titleNoteId}
          values={values}
        />
      </div>
      <EditorFooter
        onCancel={onCancel}
        saveDisabled={blockedReason !== null}
        saveLabel={isSaving ? "Saving…" : "Add"}
      >
        <p
          className="text-muted-foreground min-w-0 flex-1 truncate text-xs"
          id={titleNoteId}
          title={readTitle ?? undefined}
        >
          {readTitle ? (
            <>
              Saves as <span className="text-foreground">“{readTitle}”</span>
            </>
          ) : null}
        </p>
      </EditorFooter>
    </form>
  );
}

/** What both forms show, from the color to the words for what isn't set. */
function EventFields({
  blockedReason,
  children,
  event,
  isSaving,
  joinLeads = false,
  onChange,
  series,
  seriesTimeZone,
  titleNoteId,
  values,
}: {
  /** Why the times can't be saved, under them. */
  blockedReason: string | null;
  /** Who's invited. */
  children?: ReactNode;
  /** None for a new one. */
  event?: GoogleEvent;
  isSaving: boolean;
  joinLeads?: boolean;
  onChange: (changed: Partial<EventFormValues>) => void;
  series?: ReturnType<typeof useRecurringEventMaster>;
  /** Where the repeat's days count. */
  seriesTimeZone: string;
  /** What says how a new event's typed title is saved. */
  titleNoteId?: string;
  values: EventFormValues;
}) {
  const [showsEndDay, setShowsEndDay] = useState(false);
  const [showsPlace, setShowsPlace] = useState(false);
  const isRuleUnavailable = series?.ruleUnavailable === true;
  const { hasLine: repeats, ...repeatBox } = useLineOrWord(
    values.recurrence.length > 0 || isRuleUnavailable
  );
  // A change made while the series loads would keep its old rule.
  if (repeatBox.isOpen && isRuleUnavailable) {
    repeatBox.onOpenChange(false);
  }
  const endRef = useRef<HTMLButtonElement>(null);
  const { meetingLink, notesLink } = eventLinks({ ...event, ...values });
  const isMeetingAsked = Boolean(values.conferenceData?.createRequest);
  const hasPlace = showsPlace || values.location !== "";
  // The key keeps what's pressed when its word becomes a line.
  const repeat = (
    <EventRepeat
      {...repeatBox}
      key="repeat"
      onChange={(recurrence) => onChange({ recurrence })}
      series={series}
      showsRule={repeats}
      timeZone={seriesTimeZone}
      values={values}
    />
  );

  return (
    <>
      <div className="relative">
        <EventColor
          onChange={(colorId) => onChange({ colorId })}
          values={values}
        />
        <EditorTitle
          example={titleNoteId && "Lunch with Ana Friday 1pm"}
          noteId={titleNoteId}
          onChange={(summary) => onChange({ summary })}
          required={titleNoteId !== undefined}
          value={values.summary}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3">
        <EditorLine icon={<CalendarClock />}>
          <EventWhen
            endRef={endRef}
            onChange={onChange}
            setShowsEndDay={setShowsEndDay}
            showsEndDay={showsEndDay}
            values={values}
          />
        </EditorLine>
        {blockedReason ? (
          <p className="text-destructive w-full pb-1.5 text-xs" role="alert">
            {blockedReason}
          </p>
        ) : null}
        <MeetingLine
          isAsked={isMeetingAsked}
          leads={joinLeads}
          link={meetingLink}
          onRemove={() => onChange({ conferenceData: undefined })}
        />
        {hasPlace ? (
          <EditorLine className="flex-nowrap items-start" icon={<MapPin />}>
            <EventPlace
              isSaving={isSaving}
              onChange={(location) => {
                // Emptied, it's still there to type in.
                setShowsPlace(true);
                onChange({ location });
              }}
              place={values.location}
            />
          </EditorLine>
        ) : null}
        {children}
        <EditorLine
          className="flex-nowrap items-start"
          icon={<TextAlignStart />}
        >
          <textarea
            aria-label="Notes"
            className={cn(EDITOR_FIELD, "py-1")}
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="Notes"
            rows={rowsOf(values.description)}
            value={values.description}
          />
          {notesLink ? <OpenLink href={notesLink} /> : null}
        </EditorLine>
        {repeats ? repeat : null}
        <EventCalendar
          onChange={onChange}
          staysInAccount={event !== undefined}
          values={values}
        />
        {/* The words start a line of their own, under it. */}
        <EditorLine className="h-0" icon={<Plus />} />
        {values.allDay ? null : (
          <EditorValue
            className="text-muted-foreground"
            onClick={() => {
              onChange({ allDay: true });
              endRef.current?.focus();
            }}
          >
            All day
          </EditorValue>
        )}
        {showsEndDay || endsAnotherDay(values) ? null : (
          <EditorValue
            className="text-muted-foreground"
            onClick={() => setShowsEndDay(true)}
          >
            End day
          </EditorValue>
        )}
        {repeats ? null : repeat}
        {hasPlace ? null : (
          <EditorValue
            className="text-muted-foreground"
            onClick={() => setShowsPlace(true)}
          >
            Place
          </EditorValue>
        )}
        {meetingLink || isMeetingAsked ? null : (
          <EditorValue
            className="text-muted-foreground"
            onClick={() =>
              onChange({ conferenceData: buildGoogleMeetConferenceData() })
            }
          >
            Google Meet
          </EditorValue>
        )}
      </div>
    </>
  );
}

/** The calendar it's in, to pick another. */
function EventCalendar({
  onChange,
  staysInAccount,
  values,
}: Pick<ComponentProps<typeof EventFields>, "onChange" | "values"> & {
  /** Google can't move a saved event to another account. */
  staysInAccount: boolean;
}) {
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const selected = selectedCalendar(calendars, values);
  const calendarIndex = calendars.findIndex(
    ({ calendar }) => calendar === selected
  );
  return (
    <EditorLine icon={<CalendarDays />}>
      <Select
        onValueChange={(index) => {
          const picked = calendars[Number(index)];
          if (picked) {
            onChange({
              selectedAccountId: picked.accountId,
              selectedCalendarId: picked.calendar.id,
            });
          }
        }}
        value={String(calendarIndex)}
      >
        <SelectTrigger
          aria-label="Calendar"
          className="hover:bg-muted dark:hover:bg-muted -ml-1.5 h-7 max-w-[calc(100%+0.75rem)] border-0 bg-transparent px-1.5 text-sm disabled:opacity-100 dark:bg-transparent [&>svg]:hidden"
        >
          {/* Its color is beside the title. */}
          <SelectValue>{selected?.summary}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {calendars.map(({ accountId, calendar }, index) =>
            canWriteCalendar(calendar.accessRole) &&
            (!staysInAccount || accountId === values.selectedAccountId) ? (
              <SelectItem
                key={`${accountId}::${calendar.id}`}
                value={String(index)}
              >
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{
                    background: pastelizeColor(calendar.backgroundColor),
                  }}
                />
                <span className="truncate">
                  {calendar.summary ?? "Calendar"}
                </span>
              </SelectItem>
            ) : null
          )}
        </SelectContent>
      </Select>
    </EditorLine>
  );
}

const endsAnotherDay = ({ endDate, startDate }: EventFormValues) =>
  !pickerDateToTemporal(startDate).equals(pickerDateToTemporal(endDate));

const clockText = (time: string) =>
  Temporal.PlainTime.from(time).toLocaleString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

/** "Today at 2:15 – 2:45 PM" or "Today – Fri, Dec 25 all day", each part to press. */
function EventWhen({
  endRef,
  onChange,
  setShowsEndDay,
  showsEndDay,
  values,
}: Pick<ComponentProps<typeof EventFields>, "onChange" | "values"> & {
  /** On its last part, which is always there. */
  endRef: Ref<HTMLButtonElement>;
  setShowsEndDay: (shows: boolean) => void;
  /** Asked for, with an event that ends on the day it starts. */
  showsEndDay: boolean;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const { allDay, endTime, startTime } = values;
  const day = pickerDateToTemporal(values.startDate);
  const endDay = pickerDateToTemporal(values.endDate);
  const hasEndDay = showsEndDay || endsAnotherDay(values);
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
      <DatePicker onChange={(date) => date && move({ date })} value={day}>
        <EditorValue>
          <span className="sr-only">Start day </span>
          {formatDayLabel(day, today)}
        </EditorValue>
      </DatePicker>
      {allDay ? null : (
        <TimePicker
          onChange={(time) => move({ time: Temporal.PlainTime.from(time) })}
          value={startTime}
        >
          <EditorValue>
            <span className="sr-only">Start time </span>
            at {/* AM or PM is said once where both ends share it. */}
            {!hasEndDay && startTime < "12:00" === endTime < "12:00"
              ? formatClockTime(
                  day.toZonedDateTime({ plainTime: startTime, timeZone: "UTC" })
                )
              : clockText(startTime)}
          </EditorValue>
        </TimePicker>
      )}
      {hasEndDay ? (
        <DatePicker
          defaultOpen={showsEndDay}
          isDisabled={(date) => Temporal.PlainDate.compare(date, day) < 0}
          onChange={(date) => {
            // Picked as the start's day, it's still there to press.
            setShowsEndDay(true);
            if (date) {
              onChange({ endDate: temporalToPickerDate(date) });
            }
          }}
          value={endDay}
        >
          <EditorValue>
            <span className="sr-only">End day </span>–{" "}
            {formatDayLabel(endDay, today)}
          </EditorValue>
        </DatePicker>
      ) : null}
      <TimePicker
        after={startTime}
        onChange={(time) =>
          onChange(
            changedFields(values, {
              ...values,
              endDate: endDateFor(values, time),
              endTime: time,
            })
          )
        }
        value={endTime}
      >
        <EditorValue
          id={allDay ? undefined : "event-end-time"}
          onClick={(e) => {
            if (allDay) {
              // Its times are back in the line, not a list of them open.
              e.preventDefault();
              onChange({ allDay: false });
            }
          }}
          ref={endRef}
        >
          {allDay ? (
            "all day"
          ) : (
            <>
              <span className="sr-only">End time </span>
              {hasEndDay ? "at" : "–"} {clockText(endTime)}
            </>
          )}
        </EditorValue>
      </TimePicker>
    </>
  );
}

function MeetingLine({
  isAsked,
  leads,
  link,
  onRemove,
}: {
  /** Google makes its Meet link when the event is saved. */
  isAsked: boolean;
  leads: boolean;
  link: MeetingLink | null;
  onRemove: () => void;
}) {
  if (link) {
    return <JoinLine leads={leads} link={link} />;
  }
  return isAsked ? (
    <EditorLine icon={<Video />}>
      Google Meet
      <EditorValue
        aria-label="Remove Google Meet"
        autoFocus
        className={EDITOR_ASIDE}
        onClick={({ currentTarget }) => {
          focusEditor(currentTarget);
          onRemove();
        }}
      >
        Remove
      </EditorValue>
    </EditorLine>
  ) : null;
}

function JoinLine({ leads, link }: { leads: boolean; link: MeetingLink }) {
  return (
    <EditorLine className="my-1" icon={<Video />}>
      <Button
        asChild
        className="px-3 text-sm"
        variant={leads ? "default" : "outline"}
      >
        <a href={link.url} rel="noreferrer" target="_blank">
          Join {link.label}
        </a>
      </Button>
    </EditorLine>
  );
}

const JOIN_EARLY_MS = 10 * 60_000;

/** Its call is about to start or running: opened now, it's opened to join. */
function isCallNow(event: GoogleEvent, now: Temporal.ZonedDateTime) {
  // An all-day event has no times, and passes neither comparison.
  const start = Date.parse(event.start.dateTime ?? "");
  const end = Date.parse(event.end.dateTime ?? "");
  return (
    eventLinks(event).meetingLink !== null &&
    start - JOIN_EARLY_MS <= now.epochMilliseconds &&
    now.epochMilliseconds < end
  );
}

function EventColor({
  onChange,
  values,
}: {
  /** None is the calendar's. */
  onChange: (colorId: string | undefined) => void;
  values: EventFormValues;
}) {
  const { colorId } = values;
  const calendars = useAtomValue(googleCalendarsDataAtom);
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(values.selectedAccountId)
  )?.event;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          aria-label="Color"
          className={cn(
            HUNG,
            "focus-visible:ring-ring/60 h-6 cursor-pointer rounded-md outline-none after:absolute after:-inset-1.5 focus-visible:ring-2"
          )}
          title="Color"
          type="button"
        >
          <span
            className="size-3.5 rounded-full"
            style={{
              background: resolveGoogleEventColors({
                calendarBackgroundColor: selectedCalendar(calendars, values)
                  ?.backgroundColor,
                colorId,
                palette,
              }).background,
            }}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[220px]">
        <div className="flex flex-wrap gap-2">
          {Object.entries(palette ?? {}).map(([key, { background }]) => (
            <button
              aria-label={`Color ${key}`}
              aria-pressed={colorId === key}
              className="ring-primary size-7 cursor-pointer rounded-full ring-offset-2 aria-pressed:ring-2"
              key={key}
              onClick={() => onChange(key)}
              style={{ background }}
              type="button"
            />
          ))}
          <Button
            aria-label="The calendar's color"
            aria-pressed={!colorId}
            onClick={() => onChange(undefined)}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Palette />
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** "Every week on Mon", which opens the repeat editor. */
function EventRepeat({
  isOpen,
  onChange,
  onOpenChange,
  series,
  showsRule,
  timeZone,
  values: { allDay, recurrence, ...values },
}: {
  isOpen: boolean;
  onChange: (recurrence: string[]) => void;
  onOpenChange: (opens: boolean) => void;
  /** An occurrence's repeat is its series', which loads after it. */
  series?: ReturnType<typeof useRecurringEventMaster>;
  showsRule: boolean;
  /** Where its days count. */
  timeZone: string;
  values: EventFormValues;
}) {
  const isUsable = !series?.ruleUnavailable;
  const start =
    eventStartDay(
      buildTemporalPayload({ ...values, allDay }).start,
      timeZone
    ) ?? pickerDateToTemporal(values.startDate);
  const words = describeEventRecurrence({ rules: recurrence, start, timeZone });
  const rule = getPrimaryRecurrenceRule(recurrence);
  const pattern = parseGoogleEventRecurrenceRule(rule);
  let status = isUsable || words ? null : "Loading repeat…";
  if (series?.rulePaused) {
    status = "Repeat loads when you're online";
  } else if (series?.ruleFailed) {
    status = words
      ? "The series' repeat didn't refresh"
      : "The series' repeat didn't load";
  }
  return (
    <EditorLine
      className={cn("min-h-7", !showsRule && "w-auto")}
      icon={showsRule ? <Repeat /> : null}
    >
      {isUsable || words ? (
        <RecurrenceEditor
          allDay={allDay}
          disabled={!isUsable}
          isOpen={isOpen}
          monthlyOptions={monthlyDayOptions(pattern, rule, start)}
          onChange={(next) => {
            const nextRule = buildGoogleEventRecurrenceRule(next, rule);
            if (nextRule !== (rule ?? null)) {
              // Keep recurrence lines the repeat editor does not edit.
              onChange(setPrimaryRecurrenceRule(recurrence, nextRule));
            }
          }}
          onOpenChange={onOpenChange}
          pattern={pattern}
          start={start}
          timeZone={timeZone}
          words={showsRule ? words : null}
        />
      ) : null}
      <output className="text-muted-foreground not-empty:py-1">
        {/* Filled after it mounts, or it often isn't announced. */}
        {useDeferredValue(status, null)}
      </output>
      {series?.ruleFailed ? (
        <EditorValue className={EDITOR_ASIDE} onClick={series.retry}>
          Retry
        </EditorValue>
      ) : null}
    </EditorLine>
  );
}

function EventPlace({
  isSaving,
  onChange,
  place,
}: {
  isSaving: boolean;
  onChange: (place: string) => void;
  place: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  // What was last typed there, not a saved or picked place: opening an event
  // or picking a place asks for no search.
  const [typed, setTyped] = useState("");
  const { canSearch, results: search } = useLocationSearch(typed);
  const suggestions = search.data ?? [];
  return (
    // Not Base UI's Combobox: it empties the box when nothing is picked.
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
      value={place}
    >
      <ComboboxInput
        aria-label="Place"
        autoFocus={!place}
        className={cn(EDITOR_FIELD, "mr-0 flex-1 py-1")}
        onFocus={() => setIsOpen(true)}
        placeholder="Place"
        render={
          <textarea
            onKeyDown={saveOnEnter}
            onPaste={pasteOneLine}
            rows={rowsOf(place)}
          />
        }
        spellCheck={false}
      />
      {place.trim() ? (
        <OpenLink
          href={getMapsSearchUrl(place.trim())}
          label="Open in Google Maps"
        />
      ) : null}
      <ComboboxContent>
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
  );
}

function OpenLink({ href, label }: { href: string; label?: string }) {
  const name = label ?? `Open ${href}`;
  return (
    <Button
      asChild
      className="text-muted-foreground -mr-1.5"
      size="icon"
      variant="ghost"
    >
      <a
        aria-label={name}
        href={href}
        rel="noreferrer"
        target="_blank"
        title={name}
      >
        <ArrowUpRight />
      </a>
    </Button>
  );
}

const NOT_GOING = [
  ["declined", "Not going"],
  ["tentative", "Maybe"],
  ["needsAction", "No answer"],
] as const;

/** The user's own answer, after who invited them. */
const REPLIED = {
  accepted: "you're going",
  declined: "you're not going",
  needsAction: "not answered yet",
  tentative: "you said maybe",
};

const guestName = (guest: EventGuest) =>
  guest.displayName ?? guest.email ?? "Guest";

/** The user's own answer, how many come, and who doesn't or hasn't said. */
function EventGuests({
  accountId,
  calendarId,
  event,
}: Pick<EventEditPopoverProps, "accountId" | "calendarId" | "event">) {
  const [isOpen, setIsOpen] = useState(false);
  const ownCalendar =
    useAtomValue(googleCalendarsDataAtom).find(
      (c) => c.accountId === accountId && c.calendar.id === calendarId
    )?.calendar.accessRole === "owner";
  const people = eventPeople(event.attendees);
  // On a shared calendar the answer is its owner's.
  const reply = ownCalendar && isInvitation(event) ? eventReply(event) : null;
  const organizer = event.organizer?.displayName ?? event.organizer?.email;
  // An invitation's own line says what the user answered.
  const others = reply ? people.filter((guest) => !guest.self) : people;
  return (
    <>
      {reply ? (
        <EditorLine icon={<Mail />}>
          <p className="py-1 wrap-anywhere">
            {organizer ? `${organizer} invited you` : "You're invited"},{" "}
            {REPLIED[reply]}
          </p>
        </EditorLine>
      ) : null}
      {others.length > 0 ? (
        <EditorLine icon={<Users />}>
          {people.filter((guest) => guest.responseStatus === "accepted").length}{" "}
          of {people.length} going
          <EditorFold
            isOpen={isOpen}
            onToggle={() => setIsOpen(!isOpen)}
            what="all guests"
          />
          {isOpen ? (
            <ul className="w-full space-y-1.5 pb-1.5 text-xs">
              {people.map((guest) => (
                <li
                  className="flex items-start justify-between gap-3"
                  key={guest.email ?? guest.id ?? guest.displayName}
                >
                  <div className="min-w-0 wrap-anywhere">
                    <p className="select-all">
                      {guestName(guest)}
                      {guest.self && ownCalendar ? " (you)" : null}
                    </p>
                    {guest.displayName && guest.email ? (
                      <p className="text-muted-foreground select-all">
                        {guest.email}
                      </p>
                    ) : null}
                  </div>
                  <span className="text-muted-foreground shrink-0">
                    {guestAnswer(guest)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            NOT_GOING.map(([status, label]) => {
              const names = others
                .filter((guest) => guest.responseStatus === status)
                .map(guestName);
              return names.length > 0 ? (
                <p className="w-full pb-1 text-xs wrap-anywhere" key={status}>
                  <span className="text-muted-foreground">{label}:</span>{" "}
                  {names.length > 4
                    ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
                    : names.join(", ")}
                </p>
              ) : null;
            })
          )}
        </EditorLine>
      ) : null}
    </>
  );
}

/** A locked, Gmail or birthday event: the same lines, with nothing to change. */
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
  const now = useAtomValue(nowZonedDateTimeAtom);
  const palette = useAtomValue(normalizedGoogleColorsAtomFamily(accountId));
  const calendar = useAtomValue(googleCalendarsDataAtom).find(
    (c) => c.accountId === accountId && c.calendar.id === calendarId
  )?.calendar;
  const series = useRecurringEventMaster({
    accountId,
    calendarId,
    enabled: true,
    event,
  });
  const seriesTimeZone = event.start.timeZone ?? now.timeZoneId;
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
  const { meetingLink, notesLink } = eventLinks(event);
  const place = event.location?.trim();
  const notes = event.description?.trim() ?? "";
  return (
    <>
      <div className={EDITOR_BODY}>
        <div className="relative">
          <span aria-hidden className={cn(HUNG, "h-6")}>
            <span
              className="size-3.5 rounded-full"
              style={{
                background: resolveGoogleEventColors({
                  calendarBackgroundColor: calendar?.backgroundColor,
                  colorId: event.colorId,
                  palette: palette?.event,
                }).background,
              }}
            />
          </span>
          <p className="text-lg/6 font-medium wrap-anywhere">
            {eventTitle(event)}
          </p>
        </div>
        <div>
          <EditorLine className="min-h-7" icon={<CalendarClock />}>
            {eventWhen(event, now.timeZoneId)}
          </EditorLine>
          {meetingLink ? (
            <JoinLine leads={isCallNow(event, now)} link={meetingLink} />
          ) : null}
          {place ? (
            <EditorLine className="flex-nowrap items-start" icon={<MapPin />}>
              <p className="min-w-0 flex-1 py-1 wrap-anywhere">{place}</p>
              <OpenLink
                href={getMapsSearchUrl(place)}
                label="Open in Google Maps"
              />
            </EditorLine>
          ) : null}
          <EventGuests
            accountId={accountId}
            calendarId={calendarId}
            event={event}
          />
          {notes ? (
            <EditorLine
              className="flex-nowrap items-start"
              icon={<TextAlignStart />}
            >
              <p className="min-w-0 flex-1 py-1 wrap-anywhere whitespace-pre-wrap">
                {notes}
              </p>
              {notesLink ? <OpenLink href={notesLink} /> : null}
            </EditorLine>
          ) : null}
          {repeats ? (
            <EditorLine icon={<Repeat />}>
              <p className="py-1">{repeats}</p>
            </EditorLine>
          ) : null}
          {calendarName ? (
            <EditorLine className="min-h-7" icon={<CalendarDays />}>
              {calendarName}
            </EditorLine>
          ) : null}
        </div>
      </div>
      <EditorFooter cancelLabel="Close" onCancel={onClose}>
        <Lock aria-hidden className="text-muted-foreground size-3.5 shrink-0" />
        <p className="text-muted-foreground min-w-0 flex-1 text-xs">{reason}</p>
      </EditorFooter>
    </>
  );
}
