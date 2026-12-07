import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import type { CalendarIdentifier } from "@kompose/state/atoms/visible-calendars";
import { describeEventRecurrence } from "@kompose/state/event-recurrence-words";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useAtomValue, useSetAtom } from "jotai";
import { CalendarClock, ChevronsUpDown, Repeat } from "lucide-react-native";
import React from "react";
import { AccessibilityInfo, View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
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
import type { EventEdits } from "@/hooks/use-event-editor";
import {
  eventEditorDraftAtom,
  newEventDraft,
  useEventEditor,
} from "@/hooks/use-event-editor";
import { useEventTitleReading } from "@/hooks/use-magic-task";

const PLACEHOLDER = "Lunch with Ana Friday 1pm 45m";

export interface EventComposerHandle {
  /**
   * Shows the composer with its field focused, for an event that starts
   * `minutes` after midnight on `day` unless a time is typed.
   */
  open: (day: Temporal.PlainDate, minutes: number) => void;
}

/**
 * Where a new event is typed: a card on top of the keyboard, over the
 * calendar. What the title says of the day, the time, the length and a
 * repeat shows as chips, with the calendar the event goes on. Add saves the
 * event and closes it. It is mounted with the calendar and hidden, so
 * opening it builds nothing. See documents/mobile-event-editor.md, "The
 * composer".
 */
export function EventComposer({
  calendar,
  onAdded,
  ref,
}: {
  /** The calendar a new event goes on unless another is picked. */
  calendar: CalendarIdentifier;
  /** Shows where the event went: its day, when that isn't in view. */
  onAdded: (event: EventDraft) => void;
  ref: React.Ref<EventComposerHandle>;
}) {
  const router = useRouter();
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);
  const composer = useComposer();

  // Where the event starts unless the title says otherwise: the slot that
  // was tapped, or where + puts it.
  const [start, setStart] = React.useState<{
    day: Temporal.PlainDate;
    minutes: number;
  } | null>(null);
  // What is typed stays for the next open, until it is added.
  const editsState = React.useState<EventEdits>({});
  const [{ summary = "" }, setEdits] = editsState;
  /** The chips tapped off: parts of the reading. */
  const [without, setWithout] = React.useState<ReadonlySet<string>>(new Set());

  // The event just added stays in the card as it goes down, and is cleared
  // at the next open: emptied at once, the card showed the placeholder
  // leaving.
  const isAdded = React.useRef(false);

  const reading = useEventTitleReading({
    // The model loads with the first open, not with the calendar.
    isWanted: composer.isOpen,
    title: summary,
    without,
  });
  const initialDraft = newEventDraft(
    calendar,
    start?.day ?? today,
    start?.minutes ?? 0
  );
  const { calendarMenu, canSave, draft, repeat, save, savedTitle } =
    useEventEditor({
      editsState,
      initialDraft,
      onClose: () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        isAdded.current = true;
        composer.close();
      },
      onCreate: (event, title) => {
        AccessibilityInfo.announceForAccessibility(
          `Added “${title}”, ${describeWhen(event, timeZone)}`
        );
        onAdded(event);
      },
      reading,
    });

  function clear() {
    setEdits({});
    setWithout(new Set());
  }

  React.useImperativeHandle(ref, () => ({
    open: (day, minutes) => {
      if (isAdded.current) {
        isAdded.current = false;
        clear();
      }
      setStart({ day, minutes });
      composer.open();
    },
  }));

  /** Hands what is typed, and what was taken off it, to the full page. */
  function expand() {
    setEventEditorDraft({ ...initialDraft, calendar: draft.calendar });
    router.push({
      params: {
        ...(summary ? { title: summary } : {}),
        ...(without.size > 0 ? { without: [...without].join(",") } : {}),
      },
      pathname: "/event",
    });
    composer.handOff();
    clear();
  }

  // Whether the title set the time, so taking the chip off gives its words
  // back. With nothing read, the chip is the slot's time, and stays.
  const readsWhen =
    savedTitle !== summary.trim() &&
    Boolean(
      reading.parse.task?.spans.some(
        ({ label }) => label === "S" || label === "M"
      )
    );
  const repeatWords =
    repeat.read &&
    describeEventRecurrence({
      rules: draft.recurrence,
      start: repeat.day,
      timeZone: repeat.timeZone,
    });
  const calendarChoice = calendarMenu.options.find(
    (option) => option.value === calendarMenu.value
  );

  return (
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
      placeholder={PLACEHOLDER}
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
  );
}
