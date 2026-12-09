import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import { eventReply } from "@kompose/state/google-event-guests";
import { taskTagSwatch } from "@kompose/state/tag-colors";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { ViewStyle } from "react-native";
import { View } from "react-native";
import type { AnimatedRef, AnimatedStyle } from "react-native-reanimated";
import Animated from "react-native-reanimated";
import type { Temporal } from "temporal-polyfill";
import { ALL_DAY_BAR_PT } from "./all-day-bars";
import { carriedTimes } from "./block-drag";
import {
  AllDayBlock,
  AllDayTaskBlock,
  EventCard,
  eventDetails,
  isTagBelow,
  LeavingVeil,
  LIFTED_OPACITY,
  LiftedCard,
  OffOverSidebar,
  TaskCard,
  TimeTag,
  useCalendarTextScale,
} from "./calendar-blocks";
import type { Carried } from "./carry";
import { carriedAtom } from "./carry";
import { taskDetails, useGoogleEventColors } from "./day-column";
import type { GoogleEventSource } from "./day-items";
import { TIME_GUTTER_WIDTH_PT } from "./day-strip";

const noop = () => undefined;

/** What a carried card's block shows over the hours, apart from what it is. */
interface CardShape {
  end: Temporal.ZonedDateTime;
  height: number;
  hourHeight: number;
  lifted: boolean;
  minutes: number;
  start: Temporal.ZonedDateTime;
  top: number;
  width: number;
}

/**
 * The card a finger carries, as it would drop: `bar` with "All day" under
 * it over the all-day row, and over the hours the `block` it would be,
 * with its new times. It looks picked up until it is dropped.
 */
function CarriedShape({
  bar,
  block,
  carried: { change, dropped, from, hours, leaving, onUnschedule, scrollTop },
  hourHeight,
}: {
  bar: (lifted: boolean) => ReactNode;
  block: (shape: CardShape) => ReactNode;
  carried: Carried;
  hourHeight: number;
}) {
  const timeZone = useAtomValue(timezoneAtom);
  // Lifted after it is first drawn, so it rises as a held block does.
  const [isUp, setUp] = useState(false);
  useEffect(() => setUp(true), []);
  const lifted = isUp && !dropped;
  const scale = useCalendarTextScale();
  if (change.allDay) {
    return (
      <>
        <LiftedCard lifted={lifted} pointerEvents="none">
          {bar(lifted)}
        </LiftedCard>
        {/* Above it would be under the day headers. */}
        <TimeTag below blockHeight={ALL_DAY_BAR_PT * scale} label="All day" />
      </>
    );
  }
  const { end, start } = carriedTimes(from, change, timeZone);
  // Its top, in points from midnight.
  const top =
    ((("top" in from ? from.top : 0) + change.minutes) * hourHeight) / 60;
  const tag = (
    <TimeTag
      below={isTagBelow(top - scrollTop)}
      blockHeight={hours.height}
      label={formatTimeRange(start, end)}
    />
  );
  return (
    <>
      {/* A block's ring in the page colour, as on the grid. */}
      <View className="bg-background h-full rounded-md p-px">
        {block({
          end,
          height: hours.height,
          hourHeight,
          lifted,
          minutes: end.since(start).total({ unit: "minutes" }),
          start,
          top,
          width: hours.width,
        })}
        {/* A task in the workspace, which can be let go on the sidebar. */}
        {onUnschedule ? <LeavingVeil gone={leaving} /> : null}
      </View>
      {onUnschedule ? <OffOverSidebar>{tag}</OffOverSidebar> : tag}
    </>
  );
}

function CarriedEvent({
  carried,
  hourHeight,
  source,
}: {
  carried: Carried;
  hourHeight: number;
  source: GoogleEventSource;
}) {
  const { background } = useGoogleEventColors(source);
  const title = source.event.summary || "(No title)";
  const reply = eventReply(source.event);
  return (
    <CarriedShape
      bar={() => (
        <AllDayBlock
          color={background}
          continuesAfter={false}
          continuesBefore={false}
          onPress={noop}
          reply={reply}
          title={title}
        />
      )}
      block={(shape) => (
        <EventCard
          {...shape}
          color={background}
          details={eventDetails(source.event)}
          reply={reply}
          title={title}
        />
      )}
      carried={carried}
      hourHeight={hourHeight}
    />
  );
}

function CarriedTask({
  carried,
  hourHeight,
  task,
}: {
  carried: Carried;
  hourHeight: number;
  task: TaskSelectDecoded;
}) {
  const color = taskTagSwatch(task.tags);
  const done = task.status === "done";
  return (
    <CarriedShape
      bar={() => (
        <AllDayTaskBlock
          color={color}
          done={done}
          onPress={noop}
          onToggleDone={noop}
          title={task.title}
        />
      )}
      block={(shape) => (
        <TaskCard
          {...shape}
          color={color}
          description={task.description}
          details={taskDetails(task)}
          done={done}
          onPress={noop}
          onToggleDone={noop}
          title={task.title}
        />
      )}
      carried={carried}
      hourHeight={hourHeight}
    />
  );
}

/**
 * What a finger carries by its body is drawn here, over the all-day row and
 * the hours, so it can be over either: each of those clips what it draws.
 * The drag session places it (`style`), and the carried block itself isn't
 * drawn meanwhile. It takes no touches.
 */
export function CarryLayer({
  hourHeight,
  layerRef,
  style,
}: {
  hourHeight: number;
  layerRef: AnimatedRef<Animated.View>;
  style: AnimatedStyle<ViewStyle>;
}) {
  const carried = useAtomValue(carriedAtom);
  return (
    <Animated.View
      className="absolute top-0 right-0 bottom-0 overflow-hidden"
      pointerEvents="none"
      ref={layerRef}
      style={{ left: TIME_GUTTER_WIDTH_PT }}
    >
      {carried ? (
        <Animated.View
          style={[{ opacity: LIFTED_OPACITY, position: "absolute" }, style]}
        >
          {"source" in carried.what ? (
            <CarriedEvent
              carried={carried}
              hourHeight={hourHeight}
              source={carried.what.source}
            />
          ) : (
            <CarriedTask
              carried={carried}
              hourHeight={hourHeight}
              task={carried.what.task}
            />
          )}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
