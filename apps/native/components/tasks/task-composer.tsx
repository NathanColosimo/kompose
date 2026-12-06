import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { getTaskRecurrenceDisplayText } from "@kompose/state/task-recurrence";
import { formatDuration } from "@kompose/state/temporal-utils";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  CalendarClock,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Clock,
  Link2,
  Maximize2,
  Text as NoteIcon,
  Repeat,
  X,
} from "lucide-react-native";
import React from "react";
import type { TextInputInstance } from "react-native";
import {
  AccessibilityInfo,
  Keyboard,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import type { Temporal } from "temporal-polyfill";
import { FormTitleReading, VALUE_FILL } from "@/components/form/form";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { addedNotice } from "@/components/tasks/added-notice";
import type { NewTaskGiven } from "@/components/tasks/new-task-link";
import type { ReadField } from "@/components/tasks/reading-without";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { useTitleReading } from "@/hooks/use-magic-task";
import type { TaskDraft, TaskEdits } from "@/hooks/use-task-editor";
import { newTaskDraft, useTaskEditor } from "@/hooks/use-task-editor";
import { useColorScheme } from "@/lib/color-scheme-context";
import {
  formatDayLabel,
  formatPlainTime,
  spokenDuration,
} from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** The room between the card and the keyboard, and the screen's sides. */
const MARGIN = 8;
/** A drag down this far, or a flick this fast (pt/s), closes the composer. */
const CLOSE_DRAG_PT = 40;
const CLOSE_FLICK = 500;
/** Where the card is while the composer is closed: below the screen. */
const OFF_SCREEN = 2000;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** How far into its open the card is fully drawn (`riding`'s opacity). */
const DRAWN_AT = 0.25;
/** The spring iOS moves its keyboard with. */
const KEYBOARD_SPRING = { damping: 500, mass: 3, stiffness: 1000 };

/** How long the composer says where a task went, unless a key is pressed. */
const NOTICE_MS = 5000;

const TITLE_FONT = "font-sans-medium text-[17px] leading-[1.42]";
const PLACEHOLDER = "Call mom tomorrow at 4 for 30m";

export interface TaskComposerHandle {
  /**
   * Shows the composer with its field focused. `linked` is what a link
   * asked for: the text to start from, and the task's start and tags in
   * place of the list's.
   */
  open: (linked?: { given: NewTaskGiven; text: string }) => void;
}

/** One thing a new task will have, which a tap takes off again. */
interface Chip {
  /** What the tap takes off: a part of the reading, or a tag's ID. */
  field: ReadField | (string & {});
  icon?: LucideIcon;
  key: string;
  label: string;
  /** For VoiceOver, when `label` would be read wrongly ("30m" as metres). */
  spoken?: string;
  tag?: TagSelect;
}

/**
 * What `draft` has that the composer shows: its start, repeat, length (when
 * it was read: every task has one), due date, links, note and tags.
 */
function chipsFor({
  draft,
  readMinutes,
  tags,
  today,
}: {
  draft: TaskDraft;
  readMinutes: number | null;
  tags: TagSelect[];
  today: Temporal.PlainDate;
}): Chip[] {
  const chips: Chip[] = [];
  if (draft.startDate) {
    const day = formatDayLabel(draft.startDate, today);
    chips.push({
      field: "start",
      icon: CalendarClock,
      key: "start",
      label: draft.startTime
        ? `${day} ${formatPlainTime(draft.startTime)}`
        : day,
    });
  }
  if (draft.recurrence) {
    chips.push({
      field: "repeat",
      icon: Repeat,
      key: "repeat",
      label: getTaskRecurrenceDisplayText(draft.recurrence),
    });
  }
  if (readMinutes) {
    chips.push({
      field: "duration",
      icon: Clock,
      key: "duration",
      label: formatDuration(readMinutes),
      spoken: spokenDuration(readMinutes),
    });
  }
  if (draft.dueDate) {
    chips.push({
      field: "due",
      icon: CalendarDays,
      key: "due",
      label: `Due ${formatDayLabel(draft.dueDate, today)}`,
    });
  }
  const [link, ...moreLinks] = draft.links;
  if (link) {
    const host = new URL(link.url).hostname;
    chips.push({
      field: "link",
      icon: Link2,
      key: "link",
      label: moreLinks.length > 0 ? `${host} +${moreLinks.length}` : host,
    });
  }
  if (draft.description) {
    chips.push({ field: "note", icon: NoteIcon, key: "note", label: "Note" });
  }
  for (const tag of tags) {
    if (draft.tagIds.includes(tag.id)) {
      chips.push({ field: tag.id, key: tag.id, label: tag.name, tag });
    }
  }
  return chips;
}

function ChipButton({ chip, onPress }: { chip: Chip; onPress: () => void }) {
  return (
    <Pressable
      accessibilityHint="Removes it and keeps its words in the title"
      accessibilityLabel={chip.spoken ?? chip.label}
      accessibilityRole="button"
      className={cn(
        "min-h-8 shrink flex-row items-center gap-1.5 rounded-full py-1 pr-2 pl-2.5 active:opacity-60",
        VALUE_FILL
      )}
      hitSlop={6}
      onPress={onPress}
    >
      {chip.tag ? (
        <TagGlyph className="text-muted-foreground" size={13} tag={chip.tag} />
      ) : null}
      {chip.icon ? (
        <Icon as={chip.icon} className="text-muted-foreground" size={13} />
      ) : null}
      <Text className="shrink text-[14px]" numberOfLines={1}>
        {chip.label}
      </Text>
      <Icon as={X} className="text-muted-foreground" size={12} />
    </Pressable>
  );
}

/**
 * Where a new task is typed: a card on top of the keyboard, over the Tasks
 * list, that stays open after each task for the next one. It is mounted
 * with the screen and hidden, so opening it builds nothing. See
 * documents/mobile-task-editor.md, "The composer".
 */
export function TaskComposer({
  given: listGiven,
  list,
  onShowList,
  ref,
}: {
  /** What a task added from the list on screen starts with. */
  given: NewTaskGiven;
  /** The list on screen: "inbox", "today", "upcoming", or a tag's ID. */
  list: string;
  /** Puts another list on screen, from the notice that a task went there. */
  onShowList: (list: string) => void;
  ref: React.Ref<TaskComposerHandle>;
}) {
  const router = useRouter();
  const today = useAtomValue(todayPlainDateAtom);
  const insets = useSafeAreaInsets();
  const { isDarkColorScheme } = useColorScheme();
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");
  const { tagsQuery } = useTags();
  const { deleteTask } = useTasks();

  const field = React.useRef<TextInputInstance>(null);
  const [isOpen, setIsOpen] = React.useState(false);
  // The full page has the draft, and the card is gone until the next open.
  const [isHandedOff, setIsHandedOff] = React.useState(false);
  const [linkedGiven, setLinkedGiven] = React.useState<NewTaskGiven | null>(
    null
  );
  const given = linkedGiven ?? listGiven;

  // What is typed stays for the next open, until it is added.
  const editsState = React.useState<TaskEdits>({});
  const [{ title = "" }, setEdits] = editsState;
  /** The chips tapped off: parts of the reading, and tags by ID. */
  const [without, setWithout] = React.useState<ReadonlySet<string>>(new Set());
  /**
   * The task just added, when it went to a list that isn't on screen: where
   * it went, and what Undo needs to take it back.
   */
  const [added, setAdded] = React.useState<{
    created: Promise<{ id: string; seriesMasterId: string | null }[]>;
    label: string;
    list: string;
    title: string;
    without: ReadonlySet<string>;
  } | null>(null);
  React.useEffect(() => {
    if (!added) {
      return;
    }
    const timer = setTimeout(() => setAdded(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [added]);

  const reading = useTitleReading({
    // The model loads with the first open, not with the Tasks screen.
    isWanted: isOpen,
    title,
    without,
  });
  const initialDraft = newTaskDraft({
    dueDate: null,
    startDate: without.has("start") ? null : given.startDate,
    startTime: without.has("start") ? null : given.startTime,
    tagIds: given.tagIds.filter((id) => !without.has(id)),
  });
  const { canSave, draft, save, savedTitle } = useTaskEditor({
    editsState,
    initialDraft,
    onClose: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      clear();
    },
    onCreate: (task, created) => {
      const notice = addedNotice(task, list, today);
      AccessibilityInfo.announceForAccessibility(
        notice
          ? `Added to ${notice.label}: “${savedTitle}”`
          : `Added “${savedTitle}”`
      );
      setAdded(notice && { ...notice, created, title, without });
    },
    reading,
    task: null,
  });

  function clear() {
    setEdits({});
    setWithout(new Set());
  }

  /** Takes back the task just added, and puts its text in the field again. */
  function undo() {
    if (!added) {
      return;
    }
    setEdits({ title: added.title });
    setWithout(added.without);
    setAdded(null);
    added.created
      .then((tasks) => {
        // A task that repeats goes with every time it would have come.
        const first =
          tasks.find((task) => task.id === task.seriesMasterId) ?? tasks[0];
        if (first) {
          deleteTask.mutate({
            id: first.id,
            scope: first.seriesMasterId ? "following" : "this",
          });
        }
      })
      // The add failed, and said so: there is nothing to take back.
      .catch(() => undefined);
  }

  // 1 while the composer is open, and on its way there and back. A shared
  // value, so the card shows in the frame after the touch whatever React
  // is doing.
  const shown = useSharedValue(0);
  // How far a drag has pulled the card down.
  const drag = useSharedValue(0);
  // How far up the card sits: where the keyboard will stop. The card goes
  // there ahead of the keyboard instead of riding it up, because nothing in
  // the app moves while iOS sets a keyboard up: a card that followed the
  // keyboard (`useAnimatedKeyboard`, or a spring from the keyboard's
  // events) sat under it for the first frames of every open. Down, it does
  // follow. The height is the last keyboard's, so the first open of a
  // launch starts on the tab bar and moves when the keyboard says how high
  // it is.
  const lift = useSharedValue(0);
  const keyboardHeight = React.useRef(0);

  // Set by `open` until its field is focused, which waits for the card to be
  // drawn whole: setting a keyboard up holds the main thread, the first
  // keyboard of a launch for 150 to 650 ms, and a field focused two frames
  // after the touch sometimes held a card that had not been drawn yet.
  const isFocusDue = useSharedValue(false);
  const focusField = () => field.current?.focus();
  useAnimatedReaction(
    () => isFocusDue.get() && shown.get() >= DRAWN_AT,
    (isDrawn) => {
      if (isDrawn) {
        isFocusDue.set(false);
        // A frame on, when the frame with the card has gone to the screen.
        requestAnimationFrame(() => scheduleOnRN(focusField));
      }
    }
  );

  React.useImperativeHandle(ref, () => ({
    open: (linked) => {
      if (linked) {
        setLinkedGiven(linked.given);
        setEdits({ title: linked.text });
        setWithout(new Set());
      }
      setIsHandedOff(false);
      drag.set(0);
      lift.set(keyboardHeight.current);
      shown.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
      isFocusDue.set(true);
      setIsOpen(true);
    },
  }));

  // The composer is open for as long as its field has the keyboard, so
  // every way of putting the keyboard away closes it.
  function close() {
    field.current?.blur();
  }
  function closed() {
    isFocusDue.set(false);
    shown.set(withTiming(0, { duration: 150, easing: EASE_OUT }));
    setIsOpen(false);
    setLinkedGiven(null);
    setAdded(null);
  }

  /** Hands what is typed, and what was taken off it, to the full page. */
  function expand() {
    router.push({
      params: {
        ...(initialDraft.startDate
          ? { startDate: initialDraft.startDate.toString() }
          : {}),
        ...(initialDraft.startTime
          ? {
              startTime: initialDraft.startTime.toString({
                smallestUnit: "minute",
              }),
            }
          : {}),
        ...(initialDraft.tagIds[0] ? { tagId: initialDraft.tagIds[0] } : {}),
        ...(title ? { title } : {}),
        ...(without.size > 0 ? { without: [...without].join(",") } : {}),
      },
      pathname: "/task/new",
    });
    // Hidden by React, in the render that empties the field: the shared
    // values don't reach a screen while another is pushed over it, and the
    // card stayed up, empty, as the page slid in.
    setIsHandedOff(true);
    clear();
    close();
  }

  const chips = chipsFor({
    draft,
    readMinutes: reading.parse.task?.durationMinutes ?? null,
    tags: tagsQuery.data ?? [],
    today,
  });

  React.useEffect(() => {
    const shows = Keyboard.addListener("keyboardWillShow", (event) => {
      keyboardHeight.current = event.endCoordinates.height;
      lift.set(
        withTiming(keyboardHeight.current, { duration: 200, easing: EASE_OUT })
      );
    });
    const hides = Keyboard.addListener("keyboardWillHide", () =>
      lift.set(withSpring(0, KEYBOARD_SPRING))
    );
    return () => {
      shows.remove();
      hides.remove();
    };
  }, [lift]);
  // Each tab's safe area ends at the top of the tab bar, so until the
  // keyboard is higher than the bar the card rests on the bar.
  const rest = insets.bottom;
  const riding = useAnimatedStyle(() => ({
    // Solid from the first frame, and faded only at the end of closing: a
    // fade in would stop half way while the keyboard is set up.
    opacity: Math.min(1, shown.get() / DRAWN_AT),
    transform: [
      {
        translateY:
          shown.get() === 0
            ? OFF_SCREEN
            : drag.get() - Math.max(lift.get(), rest) - MARGIN,
      },
    ],
  }));
  const dimming = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    onDeactivate: (event) => {
      "worklet";
      if (event.translationY > CLOSE_DRAG_PT || event.velocityY > CLOSE_FLICK) {
        scheduleOnRN(close);
      } else {
        drag.set(
          withSpring(0, {
            dampingRatio: 0.8,
            duration: 400,
            velocity: event.velocityY,
          })
        );
      }
    },
    onUpdate: (event) => {
      "worklet";
      // Up, it gives less and less.
      drag.set(
        event.translationY > 0
          ? event.translationY
          : -Math.sqrt(-event.translationY)
      );
    },
  });

  return (
    // Never `pointerEvents="none"`, here or on the card: iOS won't give the
    // keyboard to a field inside a view that takes no touches. Closed, the
    // card is off the screen instead.
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents={isOpen ? "auto" : "none"}
        style={[
          StyleSheet.absoluteFill,
          {
            // The header above is the system's and stays as it is, so the
            // dimming starts from nothing under it.
            backgroundImage: `linear-gradient(to bottom, transparent, ${isDarkColorScheme ? "rgba(0,0,0,0.5)" : "rgba(0,0,0,0.2)"} 30%)`,
          },
          dimming,
        ]}
      >
        <Pressable onPress={close} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          className="absolute bottom-0"
          style={[{ left: MARGIN, right: MARGIN }, riding]}
        >
          <View
            accessibilityElementsHidden={!isOpen}
            accessibilityViewIsModal={isOpen}
            className={cn(
              "border-border bg-card rounded-3xl px-2 py-2 shadow-lg shadow-black/20",
              isHandedOff && "opacity-0"
            )}
            importantForAccessibility={isOpen ? "auto" : "no-hide-descendants"}
            onAccessibilityEscape={close}
            style={{ borderWidth: StyleSheet.hairlineWidth }}
          >
            <View className="flex-row items-end gap-1">
              {/* The field is as tall as this hidden copy of its text, which
                stops at three lines; the field scrolls past that. Both set
                their lines the same height, so a scrolled field shows
                whole lines. */}
              <View className="flex-1 py-1.5 pl-2">
                <Text
                  accessibilityElementsHidden
                  className={cn(TITLE_FONT, "opacity-0")}
                  importantForAccessibility="no"
                  numberOfLines={3}
                >
                  {`${title}\u200b`}
                </Text>
                <TextInput
                  accessibilityLabel="New task"
                  className={cn(
                    // iOS sets the letters low in a taller line, so the last
                    // line's tails need room under it.
                    "absolute inset-0 mt-1.5 mb-[3px] ml-2 p-0 pb-[3px]",
                    TITLE_FONT,
                    !title && "font-sans"
                  )}
                  multiline
                  onBlur={closed}
                  onChangeText={(text) => {
                    setEdits({ title: text });
                    // The next task is being typed.
                    setAdded(null);
                  }}
                  onSubmitEditing={save}
                  placeholder={PLACEHOLDER}
                  placeholderTextColor={placeholderColor}
                  ref={field}
                  selectionColor={textColor}
                  style={{ color: textColor }}
                  submitBehavior="submit"
                  value={title}
                />
              </View>
              <Pressable
                accessibilityLabel="More details"
                accessibilityRole="button"
                className="size-9 items-center justify-center rounded-full active:opacity-60"
                hitSlop={4}
                onPress={expand}
              >
                <Icon
                  as={Maximize2}
                  className="text-muted-foreground"
                  size={17}
                />
              </Pressable>
              <Pressable
                accessibilityLabel="Add task"
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSave }}
                className={cn(
                  "bg-foreground min-h-9 justify-center rounded-full px-4 active:opacity-60",
                  !canSave && "opacity-30"
                )}
                disabled={!canSave}
                hitSlop={4}
                onPress={save}
              >
                <Text className="font-sans-medium text-background text-[15px]">
                  Add
                </Text>
              </Pressable>
            </View>
            <View className="px-2">
              <FormTitleReading saved={savedTitle} typed={title}>
                {chips.length > 0 ? (
                  <View className="w-full flex-row flex-wrap gap-2 pb-1">
                    {chips.map((chip) => (
                      <ChipButton
                        chip={chip}
                        key={chip.key}
                        onPress={() =>
                          setWithout((current) =>
                            new Set(current).add(chip.field)
                          )
                        }
                      />
                    ))}
                  </View>
                ) : null}
              </FormTitleReading>
              {added ? (
                // Where the chips were. Undo keeps its width; the place
                // gives way when the two don't fit one line.
                <View className="flex-row items-center gap-3 pt-2 pb-1">
                  <Pressable
                    accessibilityHint="Shows that list"
                    accessibilityLabel={`Added to ${added.label}`}
                    accessibilityRole="button"
                    className="shrink flex-row items-center gap-1.5 active:opacity-60"
                    hitSlop={8}
                    onPress={() => onShowList(added.list)}
                  >
                    <Icon
                      as={CircleCheck}
                      className="text-muted-foreground"
                      size={15}
                    />
                    <Text
                      className="text-muted-foreground shrink text-[14px]"
                      numberOfLines={1}
                    >
                      {added.label}
                    </Text>
                    <Icon
                      as={ChevronRight}
                      className="text-muted-foreground"
                      size={14}
                    />
                  </Pressable>
                  <View className="flex-1" />
                  <Pressable
                    accessibilityHint="Takes the task back and puts its text in the field"
                    accessibilityRole="button"
                    className="active:opacity-60"
                    hitSlop={8}
                    onPress={undo}
                  >
                    <Text className="font-sans-medium text-[14px]">Undo</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
