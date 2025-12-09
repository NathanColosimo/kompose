import { MenuView } from "@expo/ui/community/menu";
import { memo } from "react";
import { View } from "react-native";
import type { Temporal } from "temporal-polyfill";
import { Text } from "@/components/ui/text";
import type { AllDayBar, AllDayLayout } from "./all-day-bars";
import {
  ALL_DAY_BAR_PT,
  ALL_DAY_GAP_PT,
  ALL_DAY_MORE_PT,
  MAX_ALL_DAY_LANES,
} from "./all-day-bars";
import {
  AllDayBlock,
  MAX_CALENDAR_TEXT_SCALE,
  useCalendarTextScale,
} from "./calendar-blocks";
import { createGutterPt, useGoogleEventColors } from "./day-column";
import type { AllDayGoogleEvent, ByDay, GoogleEventSource } from "./day-items";
import { eventKey } from "./day-items";
import type { DayPager } from "./day-strip";
import { DayStripRow } from "./day-strip";

/** An all-day event's bar on a page, coloured like its timed events. */
const AllDayEventBar = memo(function AllDayEventBarInner({
  continuesAfter,
  continuesBefore,
  item,
  onOpen,
}: Pick<AllDayBar, "continuesAfter" | "continuesBefore" | "item"> & {
  onOpen: (source: GoogleEventSource) => void;
}) {
  const { background } = useGoogleEventColors(item.source);
  return (
    <AllDayBlock
      color={background}
      continuesAfter={continuesAfter}
      continuesBefore={continuesBefore}
      onPress={() => onOpen(item.source)}
      title={item.source.event.summary || "(No title)"}
    />
  );
});

/**
 * "+N more" under a day's bars, which opens a native menu of every all-day
 * event that day; picking one opens it.
 */
function MoreAllDay({
  count,
  date,
  items,
  onOpen,
}: {
  /** How many of the day's events have no bar. */
  count: number;
  date: Temporal.PlainDate;
  items: AllDayGoogleEvent[];
  onOpen: (source: GoogleEventSource) => void;
}) {
  return (
    <MenuView
      actions={items.map((item) => ({
        id: eventKey(item.source),
        title: item.source.event.summary || "(No title)",
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = items.find(
          (item) => eventKey(item.source) === nativeEvent.event
        );
        if (picked) {
          onOpen(picked.source);
        }
      }}
      // The menu's host has no size of its own.
      style={{ height: "100%" }}
      title={date.toLocaleString(undefined, {
        day: "numeric",
        month: "long",
        weekday: "long",
      })}
    >
      <View
        accessibilityHint="Lists every all-day event this day"
        accessibilityLabel={`${count} more all-day ${count === 1 ? "event" : "events"}`}
        accessibilityRole="button"
        accessible
        className="h-full justify-center rounded px-1"
      >
        <Text
          className="text-muted-foreground text-[10px]"
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
        >
          +{count} more
        </Text>
      </View>
    </MenuView>
  );
}

/**
 * The all-day row's part of the day strip. An event is one bar across the
 * days it covers on a page (`allDayLayout`), in the first rows; a day with
 * more events than rows has "+N more" under them.
 */
export function AllDayRow({
  items,
  layout,
  onOpen,
  pager,
}: {
  items: ByDay<AllDayGoogleEvent>;
  layout: AllDayLayout;
  onOpen: (source: GoogleEventSource) => void;
  pager: Pick<DayPager, "count" | "days" | "dayWidth" | "stripStyle">;
}) {
  const scale = useCalendarTextScale();
  const { count, days, dayWidth } = pager;
  const inView = new Set(
    days.filter((day) => day.inView).map((day) => day.slot)
  );
  // Same edges as the timed cards below, inside their 1pt ring.
  const inset = { left: 1, right: createGutterPt(count) + 2 };
  const rowTop = (lane: number) =>
    ALL_DAY_GAP_PT + lane * (ALL_DAY_BAR_PT * scale + ALL_DAY_GAP_PT);
  return (
    <DayStripRow
      over={layout.bars.map((bar) => {
        if (bar.lane >= MAX_ALL_DAY_LANES) {
          return null;
        }
        // A bar that goes on past its page runs to the page's edge.
        const left = bar.continuesBefore ? 0 : inset.left;
        const right = bar.continuesAfter ? 0 : inset.right;
        return (
          <View
            // Bars drawn ahead are off screen: VoiceOver skips them.
            accessibilityElementsHidden={!inView.has(bar.slot)}
            key={`${eventKey(bar.item.source)}-${bar.slot}`}
            style={{
              left: bar.slot * dayWidth + left,
              position: "absolute",
              top: rowTop(bar.lane),
              width: bar.days * dayWidth - left - right,
            }}
          >
            <AllDayEventBar
              continuesAfter={bar.continuesAfter}
              continuesBefore={bar.continuesBefore}
              item={bar.item}
              onOpen={onOpen}
            />
          </View>
        );
      })}
      pager={pager}
    >
      {(day) => (
        <View className="border-border h-full border-r">
          {layout.hidden[day.slot] ? (
            <View
              style={{
                height: ALL_DAY_MORE_PT * scale,
                left: inset.left,
                position: "absolute",
                right: inset.right,
                top: rowTop(MAX_ALL_DAY_LANES),
              }}
            >
              <MoreAllDay
                count={layout.hidden[day.slot] ?? 0}
                date={day.date}
                items={items.get(day.key) ?? []}
                onOpen={onOpen}
              />
            </View>
          ) : null}
        </View>
      )}
    </DayStripRow>
  );
}
