import { commandBarOpenAtom } from "@kompose/state/atoms/command-bar";
import {
  currentDateAtom,
  nowZonedDateTimeAtom,
} from "@kompose/state/atoms/current-date";
import { useTags } from "@kompose/state/hooks/use-tags";
import { MONTHS, WEEKDAYS } from "@kompose/task-parser/datetime/lexicon";
import { readWhen, resolveWhen } from "@kompose/task-parser/when";
import { useAtomValue, useSetAtom } from "jotai";
import type { LucideIcon } from "lucide-react";
import {
  CalendarClockIcon,
  CalendarDaysIcon,
  CalendarRangeIcon,
  InboxIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import type { Temporal } from "temporal-polyfill";
import { SHORTCUTS } from "@/components/hotkeys/shortcuts";
import { tagIconMap } from "@/components/tags/tag-icon-map";
import { logOut } from "@/lib/log-out";
import { formatPlainDate } from "@/lib/temporal-utils";
import {
  chooseDayCountAtom,
  goToTodayAtom,
  showAgendaAtom,
  showMonthAtom,
  WEEK_DAYS,
} from "@/state/calendar-navigation";
import type { SidebarLeftViewSelection } from "@/state/sidebar";
import {
  sidebarLeftNarrowOpenAtom,
  sidebarLeftOpenAtom,
  sidebarLeftViewSelectionAtom,
} from "@/state/sidebar";

const LOG_OUT = "Log out";
const DAY_WORDS = [
  ...WEEKDAYS,
  ...MONTHS,
  "next",
  "the",
  "this",
  "tomorrow",
  "yesterday",
];
const GO_TO = /^go to /u;
const DAY_NUMBER = /^\d[\d/.-]*(?:st|nd|rd|th)?$/u;

/**
 * The day `text` names when it says nothing else: "jan 12", "next friday".
 * The reader alone isn't enough: it skips words it doesn't know ("sunday
 * roast") and takes "subway" for a misspelled "sunday".
 */
export function dayNamed(text: string, now: Temporal.ZonedDateTime) {
  const isDay = text
    .match(/[^\s,]+/gu)
    ?.every(
      (word) =>
        DAY_NUMBER.test(word) ||
        (word.length > 2 && DAY_WORDS.some((name) => name.startsWith(word)))
    );
  if (!isDay) {
    return null;
  }
  const { phrase } = readWhen(text);
  const when = resolveWhen(phrase, {
    // The nearest "dec 1", back or ahead: the first one since half a year ago.
    now: phrase.day?.type === "date" ? now.subtract({ months: 6 }) : now,
  });
  // A month or a week is no day.
  return when && phrase.day?.type !== "period" && !when.time && !when.lastDay
    ? when.date
    : null;
}

interface Command {
  icon: LucideIcon;
  label: string;
  /** What finds it, typed in full or begun. */
  names: string[];
  onSelect: () => void;
  shortcut?: string;
}

/**
 * The commands whose name `typed` is or begins. Log out goes `below` the row
 * that creates a task until its whole name is typed: nothing takes it back,
 * and "log" can be the start of a task.
 */
export function commandsNamed<T extends Pick<Command, "label" | "names">>(
  commands: T[],
  typed: string
) {
  const named = commands.filter(({ names }) =>
    names.some(
      (name) => name === typed || (typed.length > 2 && name.startsWith(typed))
    )
  );
  const waits = ({ label, names }: T) =>
    label === LOG_OUT && !names.includes(typed);
  return {
    above: named.filter((command) => !waits(command)),
    below: named.filter(waits),
  };
}

/** What the text typed can take you to or switch, without making a task. */
export function useCommands(search: string) {
  const { push } = useRouter();
  const pathname = usePathname();
  const { setTheme } = useTheme();
  const now = useAtomValue(nowZonedDateTimeAtom);
  const setCommandBarOpen = useSetAtom(commandBarOpenAtom);
  const setCurrentDate = useSetAtom(currentDateAtom);
  const goToToday = useSetAtom(goToTodayAtom);
  const chooseDayCount = useSetAtom(chooseDayCountAtom);
  const showMonth = useSetAtom(showMonthAtom);
  const showAgenda = useSetAtom(showAgendaAtom);
  const setListOpen = useSetAtom(sidebarLeftOpenAtom);
  const setNarrowListOpen = useSetAtom(sidebarLeftNarrowOpenAtom);
  const setList = useSetAtom(sidebarLeftViewSelectionAtom);
  const { tagsQuery } = useTags();

  const showCalendar = () => {
    setCommandBarOpen(false);
    setNarrowListOpen(false);
    if (pathname !== "/dashboard") {
      push("/dashboard");
    }
  };
  const showList = (list: SidebarLeftViewSelection) => {
    setCommandBarOpen(false);
    setListOpen(true);
    setList(list);
  };
  const chooseTheme = (theme: "dark" | "light" | "system") => {
    setCommandBarOpen(false);
    setTheme(theme);
  };

  const typed = search.trim().toLowerCase().replace(GO_TO, "");
  const day = typed.length > 2 && dayNamed(typed, now);
  const commands: Command[] = [
    {
      icon: CalendarClockIcon,
      label: SHORTCUTS.Calendar.today.does,
      names: ["today"],
      onSelect: () => {
        showCalendar();
        goToToday();
        setList({ id: "today", type: "base" });
      },
      shortcut: SHORTCUTS.Calendar.today.keys[0],
    },
    {
      icon: CalendarDaysIcon,
      label: "Show one day",
      names: ["day"],
      onSelect: () => {
        showCalendar();
        chooseDayCount(1);
      },
      shortcut: SHORTCUTS.Calendar.dayCount.keys[0],
    },
    {
      icon: CalendarDaysIcon,
      label: SHORTCUTS.Calendar.week.does,
      names: ["week"],
      onSelect: () => {
        showCalendar();
        chooseDayCount(WEEK_DAYS);
      },
      shortcut: SHORTCUTS.Calendar.week.keys[1],
    },
    {
      icon: CalendarDaysIcon,
      label: SHORTCUTS.Calendar.month.does,
      names: ["month"],
      onSelect: () => {
        showCalendar();
        showMonth();
      },
      shortcut: SHORTCUTS.Calendar.month.keys[0],
    },
    {
      icon: CalendarDaysIcon,
      label: SHORTCUTS.Calendar.agenda.does,
      names: ["agenda"],
      onSelect: () => {
        showCalendar();
        showAgenda();
      },
      shortcut: SHORTCUTS.Calendar.agenda.keys[0],
    },
    {
      icon: InboxIcon,
      label: SHORTCUTS.Tasks.inbox.does,
      names: ["inbox"],
      onSelect: () => showList({ id: "inbox", type: "base" }),
      shortcut: SHORTCUTS.Tasks.inbox.keys[0],
    },
    {
      icon: CalendarRangeIcon,
      label: SHORTCUTS.Tasks.upcoming.does,
      names: ["upcoming"],
      onSelect: () => showList({ id: "upcoming", type: "base" }),
      shortcut: SHORTCUTS.Tasks.upcoming.keys[0],
    },
    {
      icon: SettingsIcon,
      label: "Settings",
      names: ["settings"],
      onSelect: () => {
        setCommandBarOpen(false);
        push("/dashboard/settings");
      },
    },
    {
      icon: SunIcon,
      label: "Light theme",
      names: ["light theme", "light mode"],
      onSelect: () => chooseTheme("light"),
    },
    {
      icon: MoonIcon,
      label: "Dark theme",
      names: ["dark theme", "dark mode"],
      onSelect: () => chooseTheme("dark"),
    },
    {
      icon: MonitorIcon,
      label: "System theme",
      names: ["system theme", "system mode"],
      onSelect: () => chooseTheme("system"),
    },
    {
      icon: LogOutIcon,
      label: LOG_OUT,
      names: ["log out", "logout", "sign out"],
      onSelect: () => {
        setCommandBarOpen(false);
        logOut();
      },
    },
  ];
  if (day) {
    commands.unshift({
      icon: CalendarDaysIcon,
      label: `Go to ${formatPlainDate(day, {
        day: "numeric",
        month: "short",
        weekday: "short",
        year: day.year === now.year ? undefined : "numeric",
      })}`,
      names: [typed],
      onSelect: () => {
        showCalendar();
        setCurrentDate(day);
      },
    });
  }
  const { above, below } = commandsNamed(commands, typed);
  const tags = commandsNamed(
    (tagsQuery.data ?? []).map(({ icon, id, name }) => ({
      icon: tagIconMap[icon],
      label: `Show ${name}`,
      names: [name.toLowerCase()],
      onSelect: () => showList({ tagId: id, type: "tag" }),
    })),
    typed
  );
  // Always below the new task: "home" and "work" are the start of many.
  return { above, below: [...tags.above, ...below] };
}
