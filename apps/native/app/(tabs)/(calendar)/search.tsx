import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { errorMessage } from "@kompose/state/errors";
import { todayPlainDate } from "@kompose/state/temporal-utils";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router/native-stack";
import type { ParamListBase } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { useAtomValue, useSetAtom } from "jotai";
import { MapPin, Search, TextAlignStart } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { FlatList, Pressable, TextInput, View } from "react-native";
import { useAnimatedRef } from "react-native-reanimated";
import { DayHeading, EventRow } from "@/components/calendar/agenda";
import type { BlockDetail } from "@/components/calendar/calendar-blocks";
import { eventDetails } from "@/components/calendar/calendar-blocks";
import type { SearchRow } from "@/components/calendar/event-search";
import { foundBy } from "@/components/calendar/event-search";
import { useEventSearch } from "@/components/calendar/use-event-search";
import { Icon } from "@/components/ui/icon";
import { NoResults } from "@/components/ui/no-results";
import { ScrolledBar } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { draftFromEvent, eventEditorDraftAtom } from "@/hooks/use-event-editor";
import { usePaneSize } from "@/lib/layout";

// The bar outside the field: the close button and the gap between the two,
// as in the Tasks tab's search, and the bar's two margins. iOS folds field
// and button into a ••• menu when the field leaves the button less.
const BESIDE_FIELD_PT = 64;
/** The bar's margin: 20pt on the widest phones, 16pt on the others. */
const barMargin = (width: number) => (width >= 414 ? 20 : 16);

/**
 * What a found event's row says under its title: its usual details, and
 * the place or the notes when that is where the search found it
 * (`foundBy`), so the row shows why it is there. The usual details name a
 * video call in the place's stead, and a place from its start.
 */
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

/**
 * Find an event by words in its title, place or notes. The results are the
 * Agenda's rows under the days the events start on: what is to come first,
 * then what is over, under "Earlier". A row opens its event.
 */
export default function EventSearchScreen() {
  const router = useRouter();
  const timeZone = useAtomValue(timezoneAtom);
  const today = todayPlainDate(timeZone);
  const setEventEditorDraft = useSetAtom(eventEditorDraftAtom);
  // The command palette's search, carried on here.
  const { q } = useLocalSearchParams<{ q?: string }>();
  const [text, setText] = useState(q ?? "");
  const list = useAnimatedRef<FlatList>();
  const query = text.trim();
  const { error, isSearching, refetch, rows } = useEventSearch(query, today);

  // The screen is for typing, so its field has the keyboard as the screen
  // starts to come in.
  const field = useRef<TextInputInstance>(null);
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  useEffect(() => {
    // Once: the event comes again as the screen leaves.
    const unsubscribe = navigation.addListener("transitionStart", () => {
      unsubscribe();
      field.current?.focus();
    });
    return unsubscribe;
  }, [navigation]);
  const { width } = usePaneSize();
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");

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
        details={foundDetails(row.item.source.event, query)}
        onOpen={(source) => {
          setEventEditorDraft(draftFromEvent(source, timeZone));
          router.push("/event");
        }}
        row={row}
        search={query}
      />
    );
  };

  const hint = (message: string) => (
    <Text className="text-muted-foreground px-8 pt-10 text-center text-[15px]">
      {message}
    </Text>
  );
  let empty = hint(
    "Search the titles, places and notes of events from the last year to the next."
  );
  if (isSearching) {
    empty = hint("Searching…");
  } else if (query) {
    empty = <NoResults message={`No events match “${query}”`} />;
  }

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View>
          <View
            className="h-11 flex-row items-center gap-2 pr-2 pl-3"
            style={{ width: width - BESIDE_FIELD_PT - 2 * barMargin(width) }}
          >
            <Icon as={Search} size={18} strokeWidth={2.5} />
            {/* Set as the Tasks tab's search field is: the system's font,
                no corrections, and no Search key until there is text. */}
            <TextInput
              accessibilityLabel="Search events"
              autoCorrect={false}
              className="flex-1 text-[17px]"
              clearButtonMode="while-editing"
              enablesReturnKeyAutomatically
              onChangeText={setText}
              placeholder="Search events"
              placeholderTextColor={placeholderColor}
              ref={field}
              returnKeyType="search"
              selectionColor={textColor}
              style={{ color: textColor }}
            />
          </View>
        </Stack.Toolbar.View>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Close search"
          icon="xmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <FlatList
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
        ref={list}
        renderItem={renderRow}
      />
      <ScrolledBar scrollRef={list} />
    </>
  );
}
