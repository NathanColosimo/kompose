import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { useTags } from "@kompose/state/hooks/use-tags";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { deriveTaskPresentation } from "@kompose/state/task-presentation";
import { todayPlainDate } from "@kompose/state/temporal-utils";
import { useRouter } from "expo-router";
import { useAtomValue, useSetAtom } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarSearch,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CirclePlus,
  Columns3,
  Command,
  Inbox,
  List,
  PanelLeft,
  Search,
  Settings,
  Square,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { ScrollViewInstance, TextInputInstance } from "react-native";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { useEventSearch } from "@/components/calendar/use-event-search";
import { TagGlyph } from "@/components/tags/tag-glyph";
import { useKeyboardHeight } from "@/components/tasks/completed-notice";
import { pickedListAtom } from "@/components/tasks/picked-list";
import { useEndSidebarSearch } from "@/components/tasks/sidebar-search";
import { Icon } from "@/components/ui/icon";
import { MatchText } from "@/components/ui/match-text";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { draftFromEvent, eventEditorDraftAtom } from "@/hooks/use-event-editor";
import { useColorScheme } from "@/lib/color-scheme-context";
import { HOVER } from "@/lib/layout";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { KeyCommand } from "@/modules/key-commands";
import { KeyCommands } from "@/modules/key-commands";
import {
  PALETTE_COMMANDS,
  shortcutLabel,
  useRunShortcut,
  useShortcuts,
  useShortcutTitle,
} from "./shortcuts";

/** Each command's icon; a day count's is a column. */
const COMMAND_ICONS: Record<string, LucideIcon> = {
  agenda: List,
  "days-1": Square,
  "go-to-date": CalendarSearch,
  inbox: Inbox,
  month: CalendarRange,
  "new-event": CalendarPlus,
  "new-task": CirclePlus,
  next: ChevronRight,
  previous: ChevronLeft,
  settings: Settings,
  sidebar: PanelLeft,
  today: CalendarCheck,
  "today-list": CalendarClock,
  upcoming: CalendarDays,
};

/** The shortcuts that open a list, which shows the sidebar too. */
const LIST_SHORTCUTS = new Set(["inbox", "today-list", "upcoming"]);
const MAX_TASKS = 5;
const MAX_EVENTS = 4;
/** Of each, where the list has room for fewer than `CROWDED_ROWS` rows. */
const CROWDED_MAX = 2;
const CROWDED_ROWS = 7;
/** New Task and Search All Events, pinned below a search's results. */
const PINNED_COUNT = 2;
const CARD_WIDTH = 600;
const LIST_MAX_HEIGHT = 440;
/** How long after the workspace is drawn the palette is warmed up. */
const WARM_AFTER_MS = 2000;
/** The field's row, h-14. */
const FIELD_PT = 56;
/** A row, a group's heading, and the pinned rows' padding and edge. */
const ROW_PT = 44;
const GROUP_PT = 32;
const PINNED_EDGES_PT = 13;
/** The list's padding at its top and foot, py-1.5. */
const LIST_PAD_PT = 6;
/** The card's least room from the window's top, and the keyboard's. */
const EDGE_PT = 24;
/** About how long the keyboard takes to come up. */
const KEYBOARD_MS = 250;

/** The palette's own keys, answered while its field is typed in. */
const PALETTE_KEYS: KeyCommand[] = [
  {
    hidden: true,
    id: "up",
    input: "up",
    modifiers: [],
    title: "",
    typing: true,
  },
  {
    hidden: true,
    id: "down",
    input: "down",
    modifiers: [],
    title: "",
    typing: true,
  },
  {
    hidden: true,
    id: "close",
    input: "escape",
    modifiers: [],
    title: "",
    typing: true,
  },
];

interface Item {
  /** Its group's heading, on the first of the group. */
  group: string;
  icon: ReactNode;
  key: string;
  /** Its title quotes what was typed, so isn't marked. */
  quotes?: boolean;
  run: () => void;
  /** At the row's right: a command's keys. */
  shortcut?: string;
  title: string;
  /** At the row's right: a date, or a task's list, as on the web. */
  trailing?: string;
}

/**
 * The system font for a command's keys: the app's serif has no ⇧ or ⌥, and
 * they were drawn from a thinner fallback beside its ⌘.
 */
const KEYS_FONT = { fontFamily: "System" } as const;

/** The card's fade in, after which its field is focused. */
const FADE_IN_MS = 120;
const FRAME_MS = 17;

function glyph(icon: LucideIcon) {
  return <Icon as={icon} className="text-muted-foreground" size={18} />;
}

/** Whether a word of `text` starts with `query`, as Spotlight finds. */
function matches(text: string, query: string) {
  const lower = text.toLowerCase();
  let at = lower.indexOf(query);
  while (at !== -1) {
    if (at === 0 || !WORD_CHARACTER.test(lower.charAt(at - 1))) {
      return true;
    }
    at = lower.indexOf(query, at + 1);
  }
  return false;
}
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/**
 * ⌘K over the workspace, as the web's command bar: what is typed finds
 * tasks, events, lists and commands, and can be added as a task. ↑ and ↓
 * move through them, Return runs one, Esc closes.
 */
export function CommandPaletteHost() {
  const [open, setOpen] = useState(false);
  // Drawn once, unseen and unfocused, soon after the workspace is: the
  // first ⌘K since launch drew about 220 ms after a second one; warmed,
  // about 130 ms. The rest is the field's first focus, which isn't warmed:
  // it would take the keyboard from a field being typed in.
  const [warm, setWarm] = useState<"waiting" | "drawing" | "done">("waiting");
  useEffect(() => {
    const timer = setTimeout(() => setWarm("drawing"), WARM_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  useShortcuts({ palette: () => setOpen((shown) => !shown) });
  if (open) {
    return <CommandPalette onClose={() => setOpen(false)} />;
  }
  return warm === "drawing" ? (
    <CommandPalette onClose={() => setWarm("done")} unseen />
  ) : null;
}

function CommandPalette({
  onClose,
  unseen = false,
}: {
  onClose: () => void;
  /** Drawn only to warm it up: hidden, unfocused, and closed after a frame. */
  unseen?: boolean;
}) {
  const window = useWindowDimensions();
  // The list ends above the keyboard on screen, if there is one, and the
  // card rises toward the window's top as far as it takes to give the list
  // its full height, with the rows pinned below a search.
  const keyboard = useKeyboardHeight();
  const pinnedPt = PINNED_COUNT * ROW_PT + PINNED_EDGES_PT;
  const top = Math.max(
    EDGE_PT,
    Math.min(
      window.height * 0.12,
      window.height - keyboard - EDGE_PT - FIELD_PT - pinnedPt - LIST_MAX_HEIGHT
    )
  );
  const [text, setText] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  // What is typed pins New Task and Search All Events below the list.
  const pinned = text.trim() === "" ? 0 : pinnedPt;
  const listHeight = Math.min(
    LIST_MAX_HEIGHT,
    window.height - top - FIELD_PT - pinned - keyboard - EDGE_PT
  );
  // Above a keyboard, fewer of each kind, so tasks don't leave room for
  // one event only.
  const crowded = listHeight < CROWDED_ROWS * ROW_PT;
  const items = usePaletteItems(text.trim(), onClose, crowded);
  const { rows } = items;
  const all = [...rows, ...items.pinned];
  // Each row's top, so the arrows keep the highlighted row in view, and the
  // list's height cut at the last whole row that fits.
  const tops: number[] = [];
  let end = LIST_PAD_PT;
  let fit = 0;
  for (const [index, item] of rows.entries()) {
    tops.push(end);
    end += (rows[index - 1]?.group === item.group ? 0 : GROUP_PT) + ROW_PT;
    if (end <= listHeight) {
      fit = end;
    }
  }
  const shownHeight = end + LIST_PAD_PT > listHeight ? fit : listHeight;
  // A fade at the list's foot while more is below it.
  const [more, setMore] = useState(false);
  const scrolled = useRef({ content: 0, y: 0 });
  const showMore = () => {
    const { content, y } = scrolled.current;
    setMore(content - y - shownHeight > 4);
  };
  const at = Math.min(highlighted, Math.max(0, all.length - 1));
  const textColor = useColor("text");
  const { colorScheme } = useColorScheme();
  const popover = THEME[colorScheme].popover;
  const placeholderColor = useColor("textMuted");
  const list = useRef<ScrollViewInstance>(null);
  const onKey = (id: string) => {
    if (id === "close") {
      onClose();
      return;
    }
    if (all.length === 0) {
      return;
    }
    const next = (at + (id === "down" ? 1 : -1) + all.length) % all.length;
    setHighlighted(next);
    list.current?.scrollTo({
      animated: false,
      y: Math.max(0, (tops[next] ?? 0) - shownHeight / 2),
    });
  };
  useShortcuts({ close: onClose });
  useEffect(() => {
    if (unseen) {
      const frame = requestAnimationFrame(onClose);
      return () => cancelAnimationFrame(frame);
    }
  }, [onClose, unseen]);
  // Focused once the card has faded in: focused as it was drawn, the
  // first keyboard since launch held the card back 130 to 600 ms, its
  // layout coming that late with JavaScript idle; focused once laid out,
  // it held back the fade's first frames.
  const field = useRef<TextInputInstance>(null);
  const focused = useRef(false);
  const focusOnce = () => {
    if (!(unseen || focused.current)) {
      focused.current = true;
      setTimeout(() => field.current?.focus(), FADE_IN_MS + FRAME_MS);
    }
  };
  return (
    <View
      onLayout={focusOnce}
      pointerEvents={unseen ? "none" : "auto"}
      style={[StyleSheet.absoluteFill, unseen && { opacity: 0 }]}
    >
      <KeyCommands commands={PALETTE_KEYS} onCommand={onKey}>
        <Animated.View
          entering={FadeIn.duration(FADE_IN_MS)}
          exiting={FadeOut.duration(100)}
          style={StyleSheet.absoluteFill}
        >
          <Pressable
            accessibilityLabel="Close"
            className="flex-1 bg-black/20"
            onPress={onClose}
          />
        </Animated.View>
        {/* Risen with the keyboard as it comes up. */}
        <Animated.View
          className="absolute items-center"
          pointerEvents="box-none"
          style={[
            StyleSheet.absoluteFill,
            {
              paddingTop: top,
              transitionDuration: KEYBOARD_MS,
              transitionProperty: "paddingTop",
              transitionTimingFunction: "ease-out",
            },
          ]}
        >
          <Animated.View
            accessibilityViewIsModal
            className="bg-popover border-border overflow-hidden rounded-2xl border"
            entering={FadeIn.duration(120)}
            style={{
              boxShadow: "0 20px 60px rgba(0,0,0,0.25)",
              width: Math.min(CARD_WIDTH, window.width - 64),
            }}
          >
            <View className="border-border h-14 flex-row items-center gap-3 border-b px-4">
              <Icon as={Search} className="text-muted-foreground" size={20} />
              <TextInput
                accessibilityLabel="Search or type a command"
                autoCorrect={false}
                className="h-full flex-1 font-sans text-[17px]"
                onChangeText={(next) => {
                  setText(next);
                  setHighlighted(0);
                }}
                onSubmitEditing={() => all[at]?.run()}
                placeholder="Search, or type a command or a new task"
                placeholderTextColor={placeholderColor}
                ref={field}
                returnKeyType="go"
                style={{ color: textColor }}
                submitBehavior="submit"
                value={text}
              />
            </View>
            <View>
              <ScrollView
                keyboardShouldPersistTaps="handled"
                // Results that run on behind the pinned rows flash the
                // scroll bar, as a list does when it opens, and fade at the
                // foot: above a keyboard only the first may show, and read
                // as all there is.
                onContentSizeChange={(_, height) => {
                  scrolled.current.content = height;
                  showMore();
                  if (height > shownHeight) {
                    list.current?.flashScrollIndicators();
                  }
                }}
                onScroll={(event) => {
                  scrolled.current.y = event.nativeEvent.contentOffset.y;
                  showMore();
                }}
                ref={list}
                scrollEventThrottle={32}
                style={{ maxHeight: shownHeight }}
              >
                <View className="py-1.5">
                  {rows.map((item, index) => (
                    <PaletteRow
                      highlighted={index === at}
                      item={item}
                      key={item.key}
                      search={item.quotes ? "" : text.trim()}
                      showsGroup={rows[index - 1]?.group !== item.group}
                    />
                  ))}
                  {rows.length === 0 ? (
                    <Text className="text-muted-foreground px-4 py-6 text-center text-[15px]">
                      Nothing found
                    </Text>
                  ) : null}
                </View>
              </ScrollView>
              {more ? (
                <View
                  className="absolute right-0 bottom-0 left-0 h-4"
                  pointerEvents="none"
                  style={{
                    // From the card's own color unseen: `transparent` is
                    // black unseen, and the fade went gray through it.
                    experimental_backgroundImage: `linear-gradient(to bottom, ${popover.replace("hsl(", "hsla(").replace(")", ", 0)")}, ${popover})`,
                  }}
                />
              ) : null}
            </View>
            {/* Below the list, so they stay in view above the keyboard. */}
            {items.pinned.length > 0 ? (
              <View className="border-border border-t py-1.5">
                {items.pinned.map((item, index) => (
                  <PaletteRow
                    highlighted={rows.length + index === at}
                    item={item}
                    key={item.key}
                    showsGroup={false}
                  />
                ))}
              </View>
            ) : null}
          </Animated.View>
        </Animated.View>
      </KeyCommands>
    </View>
  );
}

/**
 * A row, under its group's heading where it is the group's first. A found
 * row has what was typed marked, as the sidebar's search does.
 */
function PaletteRow({
  highlighted,
  item,
  search = "",
  showsGroup,
}: {
  highlighted: boolean;
  item: Item;
  search?: string;
  showsGroup: boolean;
}) {
  return (
    <View>
      {showsGroup ? (
        <View className="h-8 justify-end px-4 pb-1">
          <Text
            accessibilityRole="header"
            className="text-muted-foreground font-sans-medium text-[12px]"
          >
            {item.group}
          </Text>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        className={cn(
          "mx-1.5 h-11 flex-row items-center gap-3 rounded-lg px-2.5 active:opacity-60",
          highlighted && "bg-foreground/10"
        )}
        onPress={item.run}
        style={HOVER}
      >
        <View className="w-5 items-center">{item.icon}</View>
        <Text className="flex-1 text-[16px]" numberOfLines={1}>
          <MatchText isTitle search={search} text={item.title} />
        </Text>
        {item.trailing ? (
          <Text className="text-muted-foreground text-[14px]">
            {item.trailing}
          </Text>
        ) : null}
        {item.shortcut ? (
          <Text className="text-muted-foreground text-[14px]" style={KEYS_FONT}>
            {item.shortcut}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

/**
 * Where a found task is, as the web's command bar says: the day it is
 * scheduled or due on the Today list ("Today", "Dec 9"), or "Inbox".
 */
function taskPlace(
  task: TaskSelectDecoded,
  timeZone: string,
  today: Temporal.PlainDate
) {
  const { destination } = deriveTaskPresentation(task, {
    now: Temporal.Now.zonedDateTimeISO(timeZone),
    timeZone,
    today,
  });
  if (destination.kind === "unmapped") {
    return;
  }
  if (destination.kind === "sidebar" && destination.view === "inbox") {
    return "Inbox";
  }
  const date = destination.date ?? today;
  return date.equals(today)
    ? "Today"
    : date.toLocaleString(undefined, { day: "numeric", month: "short" });
}

/**
 * The rows for `query`: with none, the commands. With some, the commands
 * and lists whose names start with it, so Return runs the one typed; then
 * the tasks and events it is found in, and the rest. A new task of it and
 * a search of all events for it are pinned below them.
 */
function usePaletteItems(
  query: string,
  close: () => void,
  crowded: boolean
): { pinned: Item[]; rows: Item[] } {
  const router = useRouter();
  const runShortcut = useRunShortcut();
  const setPicked = useSetAtom(pickedListAtom);
  const setEventDraft = useSetAtom(eventEditorDraftAtom);
  const timeZone = useAtomValue(timezoneAtom);
  const today = todayPlainDate(timeZone);
  const tasks = useTasks().tasksQuery.data ?? [];
  const tags = useTags().tagsQuery.data ?? [];
  const search = useEventSearch(query, today);
  const lower = query.toLowerCase();
  const done = (run: () => void) => () => {
    close();
    run();
  };
  const sidebarSearch = useEndSidebarSearch();
  const titleOf = useShortcutTitle();
  // As the rail picks a list: a search left in the sidebar ends.
  const showList = (list: string) => {
    sidebarSearch.end();
    setPicked(list);
    runShortcut("show-sidebar");
  };

  const commands: Item[] = PALETTE_COMMANDS.filter((command) =>
    matches(titleOf(command), lower)
  ).map((command) => ({
    group: "Commands",
    icon: glyph(
      COMMAND_ICONS[command.id] ??
        (command.id.startsWith("days-") ? Columns3 : Command)
    ),
    key: `command:${command.id}`,
    run: done(() => {
      runShortcut(command.id);
      if (LIST_SHORTCUTS.has(command.id)) {
        runShortcut("show-sidebar");
      }
    }),
    title: titleOf(command),
    shortcut: shortcutLabel(command),
  }));
  if (query === "") {
    return { pinned: [], rows: commands };
  }

  const newTask: Item = {
    group: "New Task",
    icon: glyph(CirclePlus),
    key: "new-task",
    run: done(() => {
      runShortcut("show-sidebar");
      router.navigate({
        params: { compose: query },
        pathname: "/(tabs)/(tasks)",
      });
    }),
    title: `New Task “${query}”`,
  };
  const taskCap = crowded ? CROWDED_MAX : MAX_TASKS;
  const matchedTasks = tasks
    .filter((task) => matches(task.title, lower))
    // Open tasks first.
    .sort((a, b) => Number(a.status === "done") - Number(b.status === "done"));
  const foundTasks: Item[] = matchedTasks
    .slice(0, taskCap)
    .map((task: TaskSelectDecoded) => ({
      group: "Tasks",
      icon: glyph(task.status === "done" ? CircleCheck : Circle),
      key: `task:${task.id}`,
      run: done(() => router.push(`/task/${task.id}`)),
      title: task.title,
      trailing: taskPlace(task, timeZone, today),
    }));
  // Past the cap, the rest are in the sidebar's search.
  if (matchedTasks.length > taskCap) {
    foundTasks.push({
      group: "Tasks",
      icon: glyph(List),
      key: "all-tasks",
      quotes: true,
      run: done(() => {
        runShortcut("show-sidebar");
        router.navigate({
          params: { search: query },
          pathname: "/(tabs)/(tasks)",
        });
      }),
      title: `Show All Tasks for “${query}”`,
    });
  }
  // A repeating event once: its next time (the rows run from today on).
  // Every time is in the search's own screen. While a new search runs, the last one's events are kept
  // only where their titles match what is typed now.
  const series = new Set<string>();
  const foundEvents: Item[] = search.rows
    .flatMap((row) => {
      if (row.type !== "event" && row.type !== "allDay") {
        return [];
      }
      const { calendarId, event } = row.item.source;
      if (search.isSearching && !matches(event.summary ?? "", lower)) {
        return [];
      }
      const id = `${calendarId}:${event.recurringEventId ?? event.id}`;
      if (series.has(id)) {
        return [];
      }
      series.add(id);
      return [row];
    })
    .slice(0, crowded ? CROWDED_MAX : MAX_EVENTS)
    .map((row) => ({
      group: "Events",
      icon: glyph(CalendarDays),
      key: `event:${row.key}`,
      run: done(() => {
        setEventDraft(draftFromEvent(row.item.source, timeZone));
        router.push("/event");
      }),
      title: row.item.source.event.summary || "(No title)",
      trailing: (row.type === "allDay"
        ? row.item.date
        : row.item.start.toPlainDate()
      ).toLocaleString(undefined, { day: "numeric", month: "short" }),
    }));
  const allEvents: Item = {
    group: "Search",
    icon: glyph(Search),
    key: "all-events",
    run: done(() =>
      router.push({
        params: { q: query },
        pathname: "/(tabs)/(calendar)/search",
      })
    ),
    title: `Search All Events for “${query}”`,
  };
  const lists: Item[] = tags
    .filter((tag) => matches(tag.name, lower))
    .map((tag) => ({
      group: "Lists",
      icon: <TagGlyph size={18} tag={tag} />,
      key: `tag:${tag.id}`,
      run: done(() => showList(tag.id)),
      title: tag.name,
    }));
  const named = [...lists, ...commands];
  const starts = named.filter((item) =>
    item.title.toLowerCase().startsWith(lower)
  );
  return {
    pinned: [newTask, allEvents],
    rows: [
      ...starts,
      ...foundTasks,
      ...foundEvents,
      ...named.filter((item) => !starts.includes(item)),
    ],
  };
}
