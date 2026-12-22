import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { googleCalendarsFailedAtom } from "@kompose/state/atoms/google-data";
import type {
  AllDayGoogleEvent,
  ByDay,
  GoogleEventSource,
  PositionedGoogleEvent,
} from "@kompose/state/day-items";
import { errorMessage } from "@kompose/state/errors";
import type { SearchRow } from "@kompose/state/event-search";
import { comingRows, foundBy } from "@kompose/state/event-search";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { atom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { MapPin, TextAlignStart } from "lucide-react-native";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo } from "react";
import { FlatList, Keyboard, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Temporal } from "temporal-polyfill";
import { clear } from "@/components/ui/bottom-fade";
import { LoadFailed } from "@/components/ui/load-failed";
import { NoResults } from "@/components/ui/no-results";
import { SearchHeader } from "@/components/ui/search-header";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { EASE_OUT } from "@/lib/easing";
import { DayHeading, EventRow } from "./agenda";
import type { BlockDetail } from "./calendar-blocks";
import { eventDetails } from "./calendar-blocks";

function foundDetails(
  event: Parameters<typeof eventDetails>[0],
  query: string
): BlockDetail[] {
  const { notes, place } = foundBy(event, query);
  const details = eventDetails(event).filter(
    (detail) => !(place && detail.icon === MapPin)
  );
  if (place) {
    details.push({ icon: MapPin, label: place });
  }
  if (notes) {
    details.push({ icon: TextAlignStart, label: notes });
  }
  return details;
}

const APPEARING = FadeIn.duration(200).easing(EASE_OUT);
const LEAVING = FadeOut.duration(150).easing(EASE_OUT);

interface ComingEvents {
  allDayEvents: ByDay<AllDayGoogleEvent>;
  timedEvents: ByDay<PositionedGoogleEvent>;
}

const hint = (message: string) => (
  <Text className="text-muted-foreground px-8 pt-10 text-center text-[15px]">
    {message}
  </Text>
);

function EventSearchResults({
  allDayEvents,
  onOpen,
  query,
  timedEvents,
  today,
}: ComingEvents & {
  onOpen: (source: GoogleEventSource) => void;
  /** The field's text, trimmed. */
  query: string;
  today: Temporal.PlainDate;
}) {
  const search = useEventSearch(query, today);
  const calendarsFailed = useAtomValue(googleCalendarsFailedAtom);
  const { error, isSearching, refetch } = search;
  const timeZone = useAtomValue(timezoneAtom);
  const background = useColor("background");
  const coming = useMemo(
    () =>
      comingRows({
        allDay: allDayEvents,
        now: Temporal.Now.zonedDateTimeISO(timeZone),
        timed: timedEvents,
        today,
      }),
    [allDayEvents, timedEvents, timeZone, today]
  );
  const rows = query ? search.rows : coming;

  const renderRow = ({ item: row }: { item: SearchRow }) => {
    if (row.type === "day") {
      return <DayHeading day={row.day} isEmpty={false} today={today} />;
    }
    if (row.type === "earlier") {
      return (
        <Text
          accessibilityRole="header"
          className="font-sans-medium px-4 pt-8 text-[20px]"
        >
          Earlier
        </Text>
      );
    }
    return (
      <EventRow
        details={query ? foundDetails(row.item.source.event, query) : undefined}
        onOpen={onOpen}
        row={row}
        search={query}
      />
    );
  };

  let empty = hint(
    "Search the titles, places and notes of events from the last year to the next."
  );
  if (isSearching) {
    empty = hint("Searching…");
  } else if (query) {
    empty = calendarsFailed ? (
      <LoadFailed what="events" />
    ) : (
      <NoResults message={`No events match “${query}”`} />
    );
  }

  return (
    <Animated.View
      // VoiceOver skips the calendar under it.
      accessibilityViewIsModal
      className="bg-background absolute inset-0"
      entering={APPEARING}
      exiting={LEAVING}
    >
      <FlatList
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ paddingBottom: 24 }}
        contentInsetAdjustmentBehavior="automatic"
        data={rows}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(row) => row.key}
        // A search that failed says so in the line above the list.
        ListEmptyComponent={error ? undefined : empty}
        ListHeaderComponent={
          error ? (
            <Pressable
              accessibilityRole="button"
              className="px-4 pt-3 active:opacity-60"
              onPress={refetch}
            >
              <Text className="text-destructive text-[15px]">
                Couldn't search: {errorMessage(error)}
              </Text>
              <Text className="font-sans-medium pt-1 text-[15px]">
                Try again
              </Text>
            </Pressable>
          ) : undefined
        }
        renderItem={renderRow}
      />
      <View
        className="absolute inset-x-0 top-0 h-5"
        pointerEvents="none"
        style={{
          backgroundImage: `linear-gradient(to bottom, ${background}, ${clear(background)})`,
        }}
      />
    </Animated.View>
  );
}

/** The search's text while it is open; null while it is closed. */
const searchTextAtom = atom<string | null>(null);
const isSearchOpenAtom = atom((get) => get(searchTextAtom) !== null);

export function useOpenEventSearch() {
  const setText = useSetAtom(searchTextAtom);
  return useCallback(() => setText(""), [setText]);
}

export function WhileSearchClosed({ children }: { children: ReactNode }) {
  return useAtomValue(isSearchOpenAtom) ? null : children;
}

/** Render it after the calendar, so the results cover it. */
export function HeaderSearch({
  onOpen,
  today,
  ...events
}: ComingEvents & {
  onOpen: (source: GoogleEventSource) => void;
  today: Temporal.PlainDate;
}) {
  const [text, setText] = useAtom(searchTextAtom);
  const close = useCallback(() => setText(null), [setText]);
  // The field is drawn afresh with the calendar (a window resized across
  // the workspace's width), empty, so a search ends with it.
  useEffect(() => close, [close]);
  if (text === null) {
    return null;
  }
  return (
    <>
      <SearchHeader
        label="Search events"
        onChangeText={setText}
        onClose={close}
      />
      <EventSearchResults
        {...events}
        onOpen={(source) => {
          Keyboard.dismiss();
          onOpen(source);
        }}
        query={text.trim()}
        today={today}
      />
    </>
  );
}
