import { pastelizeColor } from "@kompose/google-cal/colors";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { CalendarWithSource } from "@kompose/state/atoms/google-data";
import { calendarSelectionAtom } from "@kompose/state/atoms/google-data";
import { useHeaderHeight } from "expo-router/react-navigation";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { Check } from "lucide-react-native";
import { useRef } from "react";
import type { ViewInstance } from "react-native";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useEventSurface } from "@/components/calendar/calendar-blocks";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { HOVER } from "@/lib/layout";
import { useShortcuts } from "./shortcuts";

/**
 * The open Calendars popover: `x` is the middle of the button it opens
 * under, `top` the bar's bottom, both in window points.
 */
const calendarsPopoverAtom = atom<{ top: number; x: number } | null>(null);

const WIDTH = 320;
/** The card's least distance from the window's edges. */
const EDGE = 12;
/** Any larger, and the card's headings break in the middle of a word. */
const MAX_HEADING_TEXT_SCALE = 1.6;
/** Under the bar, clear of the button's glass. */
const GAP = 6;
/**
 * Where the Calendars button's middle is, from the calendar's right edge:
 * iOS lays out the four buttons after it (Calendars, ⋯, + and Search) the
 * same way at every workspace width.
 */
const CALENDARS_FROM_RIGHT = 198;

/**
 * Opens the Calendars popover under the calendar's Calendars button.
 * `paneRef` goes on the calendar's screen, to find its right edge.
 */
export function useCalendarsPopover() {
  const setPopover = useSetAtom(calendarsPopoverAtom);
  const barHeight = useHeaderHeight();
  const paneRef = useRef<ViewInstance>(null);
  return {
    open: () =>
      paneRef.current?.measureInWindow((x, _y, width) =>
        setPopover({ top: barHeight, x: x + width - CALENDARS_FROM_RIGHT })
      ),
    paneRef,
  };
}

/**
 * The Calendars popover, while it is open: a card under the bar's button,
 * as an iPad popover, where the phone has a submenu (`useCalendarsMenu`).
 * A tap outside closes it; nothing behind it is dimmed, as a popover
 * leaves it.
 */
export function CalendarsPopover() {
  const [popover, setPopover] = useAtom(calendarsPopoverAtom);
  const window = useWindowDimensions();
  // As a card: Esc closes it, and the calendar's keys wait.
  useShortcuts(
    popover ? { close: () => setPopover(null) } : {},
    popover !== null
  );
  if (!popover) {
    return null;
  }
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        accessibilityLabel="Close"
        onPress={() => setPopover(null)}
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
          left: Math.max(
            EDGE,
            Math.min(popover.x - WIDTH / 2, window.width - WIDTH - EDGE)
          ),
          maxHeight: window.height - popover.top - GAP - EDGE,
          top: popover.top + GAP,
          width: WIDTH,
        }}
      >
        <CalendarsCard />
      </Animated.View>
    </View>
  );
}

/** Every account's calendars, with Show all or Hide all at the top. */
function CalendarsCard() {
  const [{ accounts, allShown, calendarsOf, hasCalendars, isLoading }, toggle] =
    useAtom(calendarSelectionAtom);
  return (
    <>
      <View className="flex-row items-center px-4 pt-3 pb-1">
        <Text
          accessibilityRole="header"
          className="font-sans-medium flex-1 text-[17px]"
          maxFontSizeMultiplier={MAX_HEADING_TEXT_SCALE}
        >
          Calendars
        </Text>
        {hasCalendars ? (
          <Pressable
            accessibilityRole="button"
            className="active:opacity-50"
            disabled={isLoading}
            hitSlop={8}
            onPress={() => toggle("all")}
            style={HOVER}
          >
            <Text
              className="font-sans-medium text-[15px]"
              maxFontSizeMultiplier={MAX_HEADING_TEXT_SCALE}
            >
              {allShown ? "Hide all" : "Show all"}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView contentContainerClassName="pb-2">
        {hasCalendars ? null : (
          <Text className="text-muted-foreground px-4 py-3 text-[15px]">
            {isLoading
              ? "Loading calendars…"
              : "Connect a Google calendar in Settings"}
          </Text>
        )}
        {accounts.map(({ accountId, email, name }) => (
          <View key={accountId}>
            <Text
              accessibilityRole="header"
              className="font-sans-medium text-muted-foreground px-4 pt-3 pb-1 text-[13px]"
              maxFontSizeMultiplier={MAX_HEADING_TEXT_SCALE}
            >
              {email || name || "Google"}
            </Text>
            {calendarsOf(accountId).map(({ calendar, identifier, shown }) => (
              <CalendarRow
                accountId={accountId}
                calendar={calendar}
                isLoading={isLoading}
                key={calendar.id}
                onToggle={() => toggle(identifier)}
                shown={shown}
              />
            ))}
          </View>
        ))}
      </ScrollView>
    </>
  );
}

/**
 * A calendar that a tap shows or hides, with a dot in the colour the grid
 * draws its events' bars in (`useEventSurface`), so a row and its blocks
 * read as the same calendar. While any account's list is loading the rows
 * are dimmed and don't answer.
 */
function CalendarRow({
  accountId,
  calendar,
  isLoading,
  onToggle,
  shown,
}: {
  accountId: string;
  calendar: CalendarWithSource["calendar"];
  isLoading: boolean;
  onToggle: () => void;
  shown: boolean;
}) {
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(accountId)
  )?.calendar;
  const color =
    calendar.backgroundColor ??
    (calendar.colorId ? palette?.[calendar.colorId]?.background : null);
  const { bar } = useEventSurface(pastelizeColor(color));
  return (
    <Pressable
      accessibilityLabel={calendar.summary ?? "Calendar"}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: shown, disabled: isLoading }}
      className={`min-h-11 flex-row items-center gap-3 px-4 active:opacity-60 ${isLoading ? "opacity-50" : ""}`}
      disabled={isLoading}
      onPress={onToggle}
      style={HOVER}
    >
      <View className="size-3 rounded-full" style={{ backgroundColor: bar }} />
      <Text className="flex-1 text-[15px]" numberOfLines={1}>
        {calendar.summary ?? "Calendar"}
      </Text>
      {shown ? <Icon as={Check} size={18} /> : null}
    </Pressable>
  );
}
