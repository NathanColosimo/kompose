import { missingWords } from "@kompose/api/lib/text-search";
import type { Task } from "@kompose/api/routers/task/contract";
import { deriveTaskPresentation } from "@kompose/api/routers/task/presentation";
import {
  timezoneAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { hasFailedToLoad } from "@kompose/state/failed-queries";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { searchTasks } from "@kompose/state/task-search";
import { useRouter } from "expo-router";
import { useAtomValue } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import CalendarPlus from "lucide-react-native/icons/calendar-plus";
import Circle from "lucide-react-native/icons/circle";
import CirclePlus from "lucide-react-native/icons/circle-plus";
import ListTodo from "lucide-react-native/icons/list-todo";
import Search from "lucide-react-native/icons/search";
import { use, useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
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
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import { HOVER } from "@/lib/layout";
import { formatShortDate } from "@/lib/time-format";
import { cn } from "@/lib/utils";
import { RunShortcutContext, useShortcuts } from "./shortcuts";
import { lifted } from "./workspace";

const CARD_WIDTH = 600;
const LIST_MAX_PT = 440;
/** The field's row is h-14: any larger, and its text is cut. */
const MAX_FIELD_TEXT_SCALE = 2;
const FADE_MS = 120;

interface Item {
  icon: LucideIcon;
  key: string;
  run: () => void;
  title: string;
  trailing?: string;
}

/** Where a found task is, as the web's command bar says: "Inbox" or its day. */
function taskPlace(task: Task, timeZone: string, today: Temporal.PlainDate) {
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
  return date.equals(today) ? "Today" : formatShortDate(date);
}

const COMMANDS = [
  { icon: ListTodo, id: "search-tasks", title: "Search tasks" },
  { icon: CirclePlus, id: "new-task", title: "Create task" },
  { icon: CalendarPlus, id: "new-event", title: "Create event", trailing: "C" },
] as const;

/** ⌘K over the workspace: the web's command bar (documents/command-bar.md). */
export function CommandBar() {
  const [isOpen, setOpen] = useState(false);
  useShortcuts({ "command-bar": () => setOpen(true) });
  return isOpen ? <BarCard onClose={() => setOpen(false)} /> : null;
}

function BarCard({ onClose }: { onClose: () => void }) {
  const window = useWindowDimensions();
  const router = useRouter();
  const runShortcut = use(RunShortcutContext);
  const { isDarkColorScheme } = useColorScheme();
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");
  const timeZone = useAtomValue(timezoneAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const tasksQuery = useTasksQuery();
  const tasks = tasksQuery.data ?? [];
  const [view, setView] = useState<"root" | "search-tasks">("root");
  const [text, setText] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const list = useRef<ScrollViewInstance>(null);
  /** Where each row starts, by its key: they grow with the text size. */
  const rowTops = useRef(new Map<string, number>());
  const listHeight = Math.min(LIST_MAX_PT, window.height * 0.4);
  const query = text.trim();
  const type = (next: string) => {
    setText(next);
    setHighlighted(0);
    list.current?.scrollTo({ animated: false, y: 0 });
  };
  const show = (next: typeof view) => {
    setView(next);
    type("");
  };
  const closing = (then: () => void) => () => {
    onClose();
    then();
  };

  const runCommand = (id: (typeof COMMANDS)[number]["id"]) => {
    if (id === "search-tasks") {
      show(id);
      return;
    }
    onClose();
    runShortcut(id);
  };

  let rows: Item[];
  let none: string;
  if (view === "root") {
    rows = COMMANDS.filter(({ title }) => !missingWords([title], query)).map(
      ({ id, ...command }) => ({
        ...command,
        key: id,
        run: () => runCommand(id),
      })
    );
    none = "No commands found.";
  } else {
    // A repeating task is on the calendar, as on the web.
    const open = tasks.filter(
      (task) =>
        task.status !== "done" && !(task.seriesMasterId && task.startDate)
    );
    rows = (query ? searchTasks(open, query).todo : open).map((task) => ({
      icon: Circle,
      key: task.id,
      run: closing(() => router.push(`/task/${task.id}`)),
      title: task.title,
      trailing: taskPlace(task, timeZone, today),
    }));
    none = query ? "No tasks found." : "No tasks yet.";
    if (hasFailedToLoad(tasksQuery)) {
      none = "Couldn't load your tasks.";
    }
  }

  const at = Math.min(highlighted, rows.length - 1);
  const move = (by: number) => {
    if (rows.length === 0) {
      return;
    }
    const next = (at + by + rows.length) % rows.length;
    setHighlighted(next);
    list.current?.scrollTo({
      animated: false,
      y: (rowTops.current.get(rows[next]?.key ?? "") ?? 0) - listHeight / 2,
    });
  };
  useShortcuts(
    {
      close: view === "root" ? onClose : () => show("root"),
      down: () => move(1),
      "command-bar": onClose,
      up: () => move(-1),
    },
    true
  );
  const placeholder = view === "root" ? "Type a command…" : "Search tasks…";
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View
        entering={FadeIn.duration(FADE_MS)}
        exiting={FadeOut.duration(FADE_MS)}
        style={StyleSheet.absoluteFill}
      >
        <Pressable
          accessibilityLabel="Close"
          className="flex-1 bg-black/20"
          onPress={onClose}
        />
      </Animated.View>
      <View
        className="items-center"
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, { paddingTop: window.height * 0.12 }]}
      >
        <Animated.View
          accessibilityViewIsModal
          className="bg-popover overflow-hidden rounded-2xl"
          entering={FadeIn.duration(FADE_MS)}
          style={[
            { width: Math.min(CARD_WIDTH, window.width - 64) },
            lifted(isDarkColorScheme, "0 20px 60px rgba(0,0,0,0.25)"),
          ]}
        >
          <View className="border-border h-14 flex-row items-center gap-3 border-b px-4">
            <Icon as={Search} className="text-muted-foreground" size={20} />
            <TextInput
              accessibilityLabel={placeholder}
              autoCorrect={false}
              autoFocus
              className="h-full flex-1 font-sans text-[17px]"
              maxFontSizeMultiplier={MAX_FIELD_TEXT_SCALE}
              onChangeText={type}
              onSubmitEditing={() => rows[at]?.run()}
              placeholder={placeholder}
              placeholderTextColor={placeholderColor}
              returnKeyType="go"
              style={{ color: textColor }}
              submitBehavior="submit"
              value={text}
            />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            ref={list}
            style={{ maxHeight: listHeight }}
          >
            <View className="py-1.5">
              {rows.map((item, index) => (
                <Pressable
                  accessibilityRole="button"
                  className={cn(
                    "mx-1.5 min-h-11 flex-row items-center gap-3 rounded-lg px-2.5 active:opacity-60",
                    index === at && "bg-foreground/10"
                  )}
                  key={item.key}
                  onLayout={(event) => {
                    rowTops.current.set(item.key, event.nativeEvent.layout.y);
                  }}
                  onPress={item.run}
                  style={HOVER}
                >
                  <Icon
                    as={item.icon}
                    className="text-muted-foreground"
                    size={18}
                  />
                  <Text className="flex-1 text-[16px]" numberOfLines={1}>
                    {item.title}
                  </Text>
                  {item.trailing ? (
                    <Text className="text-muted-foreground text-[14px]">
                      {item.trailing}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
              {rows.length === 0 ? (
                <Text className="text-muted-foreground px-4 py-6 text-center text-[15px]">
                  {none}
                </Text>
              ) : null}
            </View>
          </ScrollView>
        </Animated.View>
      </View>
    </View>
  );
}
