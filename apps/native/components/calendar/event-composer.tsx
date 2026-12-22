import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { useAtomValue, useSetAtom } from "jotai";
import { CalendarClock, ChevronsUpDown, Repeat } from "lucide-react-native";
import React from "react";
import { View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import type {
  EventDraft,
  EventEdits,
} from "@/components/calendar/calendar-editor-types";
import { describeWhen } from "@/components/calendar/event-times";
import {
  COMPOSER_CHIP,
  Composer,
  ComposerChip,
  ComposerChipFace,
  ComposerChipIcon,
  ComposerChips,
  useComposer,
} from "@/components/composer";
import { ChoiceMenu, FormTitleReading } from "@/components/form/form";
import { UndoNotice, useUndoNotice } from "@/components/ui/undo-notice";
import { SidebarContext } from "@/components/workspace/workspace";
import {
  draftFromEvent,
  eventEditorDraftAtom,
  eventPage,
  newEventDraft,
  useEventEditor,
} from "@/hooks/use-event-editor";
import { useEventTitleReading } from "@/hooks/use-magic-task";
import { impactHaptic } from "@/lib/haptics";
import { useInspectorOver, usePaneSize } from "@/lib/layout";
import { prefetchPage } from "@/lib/page-prefetch";
import { formatPlainTime } from "@/lib/time-format";

export const EVENT_TITLE_EXAMPLE = "Lunch with Ana Fri 1pm 45m";

export interface EventComposerHandle {
  /** `minutes` is from midnight. Text typed after the last + and not added is still in it. */
  open: (day: Temporal.PlainDate, minutes: number) => void;
  /** The field is empty, or holds what was typed at this slot and not added. */
  openAtSlot: (day: Temporal.PlainDate, minutes: number) => void;
}

/** What was typed and not added, and the chips taken off its reading. */
interface Draft {
  edits: EventEdits;
  without: ReadonlySet<string>;
}

/** With less of the calendar in view beside an open page, the field has room for a word at most. */
const MIN_ROOM_PT = 340;

const EMPTY_DRAFT: Draft = { edits: {}, without: new Set() };

/** What the notice after an Add says, and what Undo and a tap on it need. */
interface Added {
  calendar: CalendarIdentifier;
  created: Promise<GoogleEvent | null>;
  detail: string;
  message: string;
}

const DELETE_FAILED = "Couldn't take the event back.";

/** Mounted with the calendar and hidden, so opening it builds nothing. */
export function EventComposer({
  calendar,
  onAdded,
  ref,
}: {
  calendar: CalendarIdentifier;
  onAdded: (event: EventDraft) => void;
  ref: React.Ref<EventComposerHandle>;
}) {
  const router = useRouter();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);
  const { deleteEvent } = useGoogleEventMutations();
  const composer = useComposer();
  const added = useUndoNotice<Added>();
  const sidebar = React.use(SidebarContext);
  const room = usePaneSize().width - useInspectorOver();

  const [start, setStart] = React.useState<{
    day: Temporal.PlainDate;
    minutes: number;
  } | null>(null);
  const editsState = React.useState<EventEdits>({});
  const [edits, setEdits] = editsState;
  const { summary = "" } = edits;
  const [without, setWithout] = React.useState<ReadonlySet<string>>(new Set());

  // The event just added stays in the card as it goes down, and is cleared
  // at the next open: emptied at once, the card showed the placeholder
  // leaving.
  const isAdded = React.useRef(false);
  // `at` is the slot the card's text belongs to, or null for +. The text of
  // the one not showing waits in `parked`.
  const at = React.useRef<string | null>(null);
  const parked = React.useRef<{
    plus: Draft;
    slot: (Draft & { at: string }) | null;
  }>({ plus: EMPTY_DRAFT, slot: null });

  const startDay = start?.day ?? today;
  const initialDraft = newEventDraft(calendar, startDay, start?.minutes ?? 0);
  const reading = useEventTitleReading({
    // The model loads with the first open, not with the calendar.
    isWanted: composer.isOpen,
    slot: initialDraft,
    title: summary,
    without,
  });
  const { calendarMenu, canSave, draft, repeat, save, savedTitle } =
    useEventEditor({
      editsState,
      initialDraft,
      onClose: () => {
        impactHaptic("Light");
        isAdded.current = true;
        composer.close();
      },
      onCreate: (event, title, created) => {
        const day = formatDayLabel(event.startDate, today);
        added.show({
          calendar: event.calendar,
          created,
          detail:
            event.allDay || !event.startTime
              ? day
              : `${day} ${formatPlainTime(event.startTime)}`,
          message: `Added “${title}”`,
        });
        onAdded(event);
      },
      reading,
    });

  function clear() {
    setEdits({});
    setWithout(new Set());
  }

  /** `slot` is the slot tapped, or null for +. */
  function open(day: Temporal.PlainDate, minutes: number, slot: string | null) {
    const shown = isAdded.current ? EMPTY_DRAFT : { edits, without };
    isAdded.current = false;
    if (at.current === null) {
      parked.current.plus = shown;
    } else {
      parked.current.slot = { ...shown, at: at.current };
    }
    let next = parked.current.plus;
    if (slot !== null) {
      next =
        parked.current.slot?.at === slot ? parked.current.slot : EMPTY_DRAFT;
    }
    at.current = slot;
    setEdits(next.edits);
    setWithout(next.without);
    added.hide();
    setStart({ day, minutes });
    if (room < MIN_ROOM_PT) {
      sidebar?.hideBesidePage();
    }
    composer.open();
  }
  React.useImperativeHandle(ref, () => ({
    open: (day, minutes) => open(day, minutes, null),
    openAtSlot: (day, minutes) => open(day, minutes, `${day} ${minutes}`),
  }));

  function undo(event: Added) {
    added.hide();
    isAdded.current = false;
    event.created.then((created) => {
      if (created) {
        deleteEvent.mutate({
          ...event.calendar,
          eventId: created.id,
          failureMessage: DELETE_FAILED,
          // A repeating event goes with every time it would have come.
          scope: created.recurrence?.length ? "all" : "this",
        });
      }
    });
  }

  function openAdded(event: Added) {
    added.hide();
    event.created.then((created) => {
      if (created) {
        const source = { ...event.calendar, event: created };
        setEventEditorDraft(draftFromEvent(source, timeZone));
        router.push(eventPage(source));
      }
    });
  }

  function expandedPage() {
    return {
      params: {
        ...(summary ? { title: summary } : {}),
        ...(without.size > 0 ? { without: [...without].join(",") } : {}),
      },
      pathname: "/event" as const,
    };
  }

  // The draft the page is built on as ⤢ is pressed, which it then opens on.
  const expanding = React.useRef<EventDraft | null>(null);
  function prepareExpand() {
    expanding.current = { ...initialDraft, calendar: draft.calendar };
    setEventEditorDraft(expanding.current);
    prefetchPage(expandedPage());
  }

  function expand() {
    setEventEditorDraft(
      expanding.current ?? { ...initialDraft, calendar: draft.calendar }
    );
    expanding.current = null;
    router.push(expandedPage());
    composer.handOff(clear);
  }

  // Whether the title set the time, so taking the chip off gives its words
  // back. With nothing read, the chip is the slot's time, and stays.
  const readsWhen =
    savedTitle !== summary.trim() &&
    Boolean(
      reading.parse.task?.allDay ||
        reading.parse.task?.spans.some(
          ({ label }) => label === "S" || label === "M"
        )
    );
  const repeatWords = repeat.read && repeat.words;
  const { notice } = added;
  const calendarChoice = calendarMenu.options.find(
    (option) => option.value === calendarMenu.value
  );

  return (
    <>
      {notice ? (
        <UndoNotice
          isKeyboardLeaving
          notice={notice}
          onDismiss={added.hide}
          onOpen={() => openAdded(notice)}
          onUndo={() => undo(notice)}
          openHint="Opens the event"
          undoHint="Deletes the event"
        />
      ) : null}
      <Composer
        addLabel="Add event"
        canAdd={canSave}
        composer={composer}
        fieldLabel="New event"
        onAdd={save}
        onChangeText={(text) => {
          setEdits((current) => ({ ...current, summary: text }));
          // An emptied field starts a new event: what was taken off the
          // last one's reading is read again.
          if (!text.trim()) {
            setWithout(new Set());
          }
        }}
        onExpand={expand}
        onExpandPressIn={prepareExpand}
        placeholder={EVENT_TITLE_EXAMPLE}
        value={summary}
      >
        <FormTitleReading saved={savedTitle} typed={summary}>
          <ComposerChips>
            <ComposerChip
              label={describeWhen(draft, timeZone)}
              leading={<ComposerChipIcon as={CalendarClock} />}
              onRemove={
                readsWhen
                  ? () =>
                      setWithout((current) =>
                        new Set(current).add("start").add("duration")
                      )
                  : undefined
              }
            />
            {repeatWords ? (
              <ComposerChip
                label={repeatWords}
                leading={<ComposerChipIcon as={Repeat} />}
                onRemove={() =>
                  setWithout((current) => new Set(current).add("repeat"))
                }
              />
            ) : null}
            {calendarChoice ? (
              <ChoiceMenu {...calendarMenu}>
                <View
                  accessibilityLabel="Calendar"
                  accessibilityRole="button"
                  accessibilityValue={{ text: calendarChoice.label }}
                  accessible
                  className={COMPOSER_CHIP}
                >
                  <ComposerChipFace
                    label={calendarChoice.label}
                    leading={
                      <View
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: calendarChoice.color }}
                      />
                    }
                    trailing={ChevronsUpDown}
                  />
                </View>
              </ChoiceMenu>
            ) : null}
          </ComposerChips>
        </FormTitleReading>
      </Composer>
    </>
  );
}
