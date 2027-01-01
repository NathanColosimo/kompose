import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { formatDayLabel } from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { atom, useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import ChevronsUpDown from "lucide-react-native/icons/chevrons-up-down";
import Repeat from "lucide-react-native/icons/repeat";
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
import {
  ChoiceMenu,
  FormTitleReading,
  MAX_TIGHT_TEXT_SCALE,
} from "@/components/form/form";
import { Text } from "@/components/ui/text";
import { UndoNotice, useUndoNotice } from "@/components/ui/undo-notice";
import {
  draftFromEvent,
  eventEditorDraftAtom,
  newEventDraft,
  useEventEditor,
} from "@/hooks/use-event-editor";
import { useEventTitleReading } from "@/hooks/use-magic-task";
import { impactHaptic } from "@/lib/haptics";
import { withoutParam } from "@/lib/link-params";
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

const EMPTY_DRAFT: Draft = { edits: {}, without: new Set() };

const isOpenAtom = atom(false);
const startAtom = atom<{ day: Temporal.PlainDate; minutes: number } | null>(
  null
);
const editsAtom = atom<EventEdits>({});
const withoutAtom = atom<ReadonlySet<string>>(new Set<string>());
/**
 * The event just added stays in the card as it goes down, and is cleared at
 * the next open: emptied at once, the card showed the placeholder leaving.
 */
const isAddedAtom = atom(false);
/**
 * `at` is the slot the card's text belongs to, or null for +. The text of
 * the one not showing waits in `slot` or `plus`.
 */
const parkedAtom = atom<{
  at: string | null;
  plus: Draft;
  slot: (Draft & { at: string }) | null;
}>({ at: null, plus: EMPTY_DRAFT, slot: null });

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
  const store = useStore();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);
  const { deleteEvent } = useGoogleEventMutations();
  const composer = useComposer(isOpenAtom);
  const added = useUndoNotice<Added>();

  const [start, setStart] = useAtom(startAtom);
  const editsState = useAtom(editsAtom);
  const [edits, setEdits] = editsState;
  const { summary = "" } = edits;
  const [without, setWithout] = useAtom(withoutAtom);
  const [isAdded, setIsAdded] = useAtom(isAddedAtom);
  const [parked, setParked] = useAtom(parkedAtom);

  const startDay = start?.day ?? today;
  const initialDraft = newEventDraft(calendar, startDay, start?.minutes ?? 0);
  const reading = useEventTitleReading({
    // The model loads with the first open, not with the calendar.
    isWanted: composer.isOpen,
    slot: initialDraft,
    title: summary,
    without,
  });
  const {
    blockedReason,
    calendarMenu,
    canSave,
    draft,
    repeat,
    save,
    savedTitle,
  } = useEventEditor({
    editsState,
    initialDraft,
    onClose: () => {
      impactHaptic("Light");
      setIsAdded(true);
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
    const shown = isAdded ? EMPTY_DRAFT : { edits, without };
    setIsAdded(false);
    const waiting =
      parked.at === null
        ? { ...parked, plus: shown }
        : { ...parked, slot: { ...shown, at: parked.at } };
    setParked({ ...waiting, at: slot });
    let next = waiting.plus;
    if (slot !== null) {
      next = waiting.slot?.at === slot ? waiting.slot : EMPTY_DRAFT;
    }
    setEdits(next.edits);
    setWithout(next.without);
    added.hide();
    setStart({ day, minutes });
    composer.open();
  }
  React.useImperativeHandle(ref, () => ({
    open: (day, minutes) => open(day, minutes, null),
    openAtSlot: (day, minutes) => open(day, minutes, `${day} ${minutes}`),
  }));

  function undo(event: Added) {
    added.hide();
    setIsAdded(false);
    void event.created.then((created) => {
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
    void event.created.then((created) => {
      if (created) {
        setEventEditorDraft(
          draftFromEvent({ ...event.calendar, event: created }, timeZone)
        );
        router.push("/event");
      }
    });
  }

  function expandedPage() {
    return {
      params: {
        ...(summary ? { title: summary } : {}),
        ...withoutParam(without),
      },
      pathname: "/event" as const,
    };
  }

  function expandedDraft() {
    return { ...initialDraft, calendar: draft.calendar };
  }

  // The draft the page is built on as ⤢ is pressed, which it then opens on.
  const expanding = React.useRef<EventDraft | null>(null);
  function prepareExpand() {
    expanding.current = expandedDraft();
    setEventEditorDraft(expanding.current);
    prefetchPage(expandedPage());
  }

  function expand() {
    setEventEditorDraft(expanding.current ?? expandedDraft());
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
        onAdd={() => {
          // A second tap can come before the card is drawn again.
          if (!store.get(isAddedAtom)) {
            save();
          }
        }}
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
          {blockedReason ? (
            <Text
              className="text-destructive text-[13px]"
              maxFontSizeMultiplier={MAX_TIGHT_TEXT_SCALE}
            >
              {blockedReason}
            </Text>
          ) : null}
        </FormTitleReading>
      </Composer>
    </>
  );
}
