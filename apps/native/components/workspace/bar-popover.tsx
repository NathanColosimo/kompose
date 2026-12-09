import {
  currentDateAtom,
  todayPlainDateAtom,
} from "@kompose/state/atoms/current-date";
import { router } from "expo-router";
import { atom, useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useRef, useState } from "react";
import type { GestureResponderEvent, ViewInstance } from "react-native";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import type { Temporal } from "temporal-polyfill";
import {
  CalendarChoices,
  useCalendarChoices,
} from "@/components/calendar/calendar-choices";
import { monthGridWeeks, WEEK_START } from "@/components/calendar/month-grid";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { calendarBarHeightAtom, HOVER, useWorkspaceRole } from "@/lib/layout";
import type { KeyCommand } from "@/modules/key-commands";
import { KeyCommands } from "@/modules/key-commands";

/**
 * A small card the calendar's bar opens under the control pressed, as an
 * iPad popover: Go to Date under the title, the calendars shown under the
 * Calendars button. The phone opens Go to Date as a sheet (`/go-to-date`)
 * and lists the calendars in its ⋯ menu (`useCalendarsMenu`). `x` is where the card's left starts (`align: "left"`,
 * under the title) or its middle (`"center"`, under a button); `top` is
 * the bar's bottom.
 */
export interface BarPopover {
  align: "center" | "left";
  kind: "calendars" | "date";
  top: number;
  x: number;
}

const barPopoverAtom = atom<BarPopover | null>(null);

const WIDTH = { calendars: 320, date: 304 } as const;
/** The card's least distance from the window's edges. */
const EDGE = 12;
/** Under the bar, clear of the button's glass. */
const GAP = 6;
const CELL = 38;

const CLOSE_KEYS: KeyCommand[] = [
  {
    hidden: true,
    id: "close",
    input: "escape",
    modifiers: [],
    title: "",
    typing: true,
  },
];

/**
 * The bar's popover, when one is open (`barPopoverAtom`). A tap outside or
 * Esc closes it; nothing behind it is dimmed, as a popover leaves it.
 */
export function BarPopoverHost() {
  const [popover, setPopover] = useAtom(barPopoverAtom);
  const window = useWindowDimensions();
  if (!popover) {
    return null;
  }
  const close = () => setPopover(null);
  const width = WIDTH[popover.kind];
  const left = popover.align === "left" ? popover.x : popover.x - width / 2;
  return (
    <View style={StyleSheet.absoluteFill}>
      <KeyCommands commands={CLOSE_KEYS} onCommand={close}>
        <Pressable
          accessibilityLabel="Close"
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View
          accessibilityViewIsModal
          className="bg-popover border-border absolute overflow-hidden rounded-2xl border"
          entering={FadeIn.duration(120)}
          exiting={FadeOut.duration(100)}
          style={{
            borderCurve: "continuous",
            boxShadow: "0 12px 40px rgba(0,0,0,0.2)",
            left: Math.max(EDGE, Math.min(left, window.width - width - EDGE)),
            maxHeight: window.height - popover.top - GAP - EDGE,
            top: popover.top + GAP,
            width,
          }}
        >
          {popover.kind === "date" ? (
            <MonthPicker onPicked={close} />
          ) : (
            <CalendarsCard />
          )}
        </Animated.View>
      </KeyCommands>
    </View>
  );
}

/**
 * A month of days in the app's type; a tap on one shows it in the grid. It
 * opens on the month the grid is on, with that day ringed and today filled,
 * as the day headers have it.
 */
function MonthPicker({ onPicked }: { onPicked: () => void }) {
  const [date, setDate] = useAtom(currentDateAtom);
  const today = useAtomValue(todayPlainDateAtom);
  const [month, setMonth] = useState(() => date.toPlainYearMonth());
  const weekdays = monthGridWeeks(month, WEEK_START)[0] ?? [];
  const pick = (day: Temporal.PlainDate) => {
    setDate(day);
    onPicked();
  };
  return (
    <View className="gap-1 p-3">
      <View className="flex-row items-center pb-1 pl-2">
        <Text
          accessibilityRole="header"
          className="font-sans-medium flex-1 text-[17px]"
        >
          {month
            .toPlainDate({ day: 1 })
            .toLocaleString(undefined, { month: "long", year: "numeric" })}
        </Text>
        <MonthButton
          icon={ChevronLeft}
          label="Previous month"
          onPress={() => setMonth(month.subtract({ months: 1 }))}
        />
        <MonthButton
          icon={ChevronRight}
          label="Next month"
          onPress={() => setMonth(month.add({ months: 1 }))}
        />
      </View>
      <View className="flex-row">
        {weekdays.map((day) => (
          <Text
            className="text-muted-foreground text-center text-[12px]"
            key={day.dayOfWeek}
            style={{ width: CELL + 2 }}
          >
            {day.toLocaleString(undefined, { weekday: "narrow" })}
          </Text>
        ))}
      </View>
      {monthGridWeeks(month, WEEK_START).map((week) => (
        <View className="flex-row" key={week[0]?.toString()}>
          {week.map((day) => (
            <DayCell
              day={day}
              inMonth={day.month === month.month}
              isPicked={day.equals(date)}
              isToday={day.equals(today)}
              key={day.toString()}
              onPress={() => pick(day)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function MonthButton({
  icon,
  label,
  onPress,
}: {
  icon: typeof ChevronLeft;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      className="size-9 items-center justify-center rounded-full active:opacity-50"
      onPress={onPress}
      style={HOVER}
    >
      <Icon as={icon} size={20} />
    </Pressable>
  );
}

function DayCell({
  day,
  inMonth,
  isPicked,
  isToday,
  onPress,
}: {
  day: Temporal.PlainDate;
  inMonth: boolean;
  isPicked: boolean;
  isToday: boolean;
  onPress: () => void;
}) {
  let circle = "";
  if (isToday) {
    circle = "bg-foreground";
  } else if (isPicked) {
    circle = "border-foreground border";
  }
  let ink = inMonth ? "" : "text-muted-foreground";
  if (isToday) {
    ink = "text-background font-sans-medium";
  }
  return (
    <Pressable
      accessibilityLabel={day.toLocaleString(undefined, {
        day: "numeric",
        month: "long",
        weekday: "long",
      })}
      accessibilityRole="button"
      accessibilityState={{ selected: isPicked }}
      className="items-center justify-center active:opacity-50"
      onPress={onPress}
      style={[{ height: CELL, width: CELL + 2 }, HOVER]}
    >
      <View
        className={`size-[34px] items-center justify-center rounded-full ${circle}`}
      >
        <Text className={`text-[15px] ${ink}`}>{day.day}</Text>
      </View>
    </Pressable>
  );
}

/** The calendars shown, with Show All or Hide All at the top. */
function CalendarsCard() {
  const choices = useCalendarChoices();
  return (
    <>
      <View className="flex-row items-center px-4 pt-3 pb-1">
        <Text
          accessibilityRole="header"
          className="font-sans-medium flex-1 text-[17px]"
        >
          Calendars
        </Text>
        {choices.hasCalendars ? (
          <Pressable
            accessibilityRole="button"
            className="active:opacity-50"
            hitSlop={8}
            onPress={choices.showAll}
            style={HOVER}
          >
            <Text className="font-sans-medium text-[15px]">
              {choices.allShown ? "Hide All" : "Show All"}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView contentContainerClassName="gap-4 px-1 pt-2 pb-3">
        <CalendarChoices choices={choices} />
      </ScrollView>
    </>
  );
}

/**
 * Where the bar's buttons are, from the calendar's right edge: iOS lays out
 * its four (Calendars, Search, ⋯, +) the same way at every workspace width.
 */
const CALENDARS_FROM_RIGHT = 198;
const MORE_FROM_RIGHT = 88;

/**
 * Opens Go to Date and the calendars shown: in the workspace as the bar's
 * popovers, under the title or the button pressed (`paneRef` is on the
 * calendar, to find its right edge); on the phone Go to Date is a sheet,
 * and the calendars are the ⋯ menu's own. From the ⋯ menu they open
 * under ⋯.
 */
export function useBarPopovers() {
  const isWorkspaceMain = useWorkspaceRole() === "main";
  const setPopover = useSetAtom(barPopoverAtom);
  const store = useStore();
  const paneRef = useRef<ViewInstance>(null);
  const underButton = (kind: BarPopover["kind"], fromRight: number) =>
    paneRef.current?.measureInWindow((x, _y, width) =>
      setPopover({
        align: "center",
        kind,
        top: store.get(calendarBarHeightAtom),
        x: x + width - fromRight,
      })
    );
  return {
    /** Under the Calendars button. */
    calendars: () => underButton("calendars", CALENDARS_FROM_RIGHT),
    /** Under the title pressed, or under ⋯. */
    date: (event?: GestureResponderEvent) => {
      if (!isWorkspaceMain) {
        router.push("/go-to-date");
        return;
      }
      if (!event) {
        underButton("date", MORE_FROM_RIGHT);
        return;
      }
      const { locationX, pageX } = event.nativeEvent;
      setPopover({
        align: "left",
        kind: "date",
        top: store.get(calendarBarHeightAtom),
        x: pageX - locationX,
      });
    },
    /** From the ⋯ menu, under ⋯. */
    moreCalendars: () => underButton("calendars", MORE_FROM_RIGHT),
    paneRef,
  };
}
