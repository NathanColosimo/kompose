import { taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { GoogleEventSource } from "@kompose/state/day-items";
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
  LIFTED_OPACITY,
  LiftedCard,
  TaskCard,
  TimeTag,
  useCalendarTextScale,
} from "./calendar-blocks";
import type { Carried } from "./carry";
import { carriedAtom } from "./carry";
import { taskDetails, useGoogleEventColors } from "./day-column";
import { TIME_GUTTER_WIDTH_PT } from "./day-strip";

const noop = () => undefined;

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

function CarriedShape({
  bar,
  block,
  carried: { change, dropped, from, hours, scrollTop },
  hourHeight,
}: {
  bar: (width: number) => ReactNode;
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
          {bar(hours.width)}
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
      </View>
      <TimeTag
        below={isTagBelow(top - scrollTop)}
        blockHeight={hours.height}
        label={formatTimeRange(start, end)}
      />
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
  const title = eventTitle(source.event);
  const reply = eventReply(source.event);
  return (
    <CarriedShape
      bar={(width) => (
        <AllDayBlock
          color={background}
          continuesAfter={false}
          continuesBefore={false}
          onPress={noop}
          reply={reply}
          title={title}
          width={width}
        />
      )}
      block={(shape) => (
        <EventCard
          {...shape}
          carried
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
      bar={(width) => (
        <AllDayTaskBlock
          color={color}
          done={done}
          onPress={noop}
          onToggleDone={noop}
          title={task.title}
          width={width}
        />
      )}
      block={(shape) => (
        <TaskCard
          {...shape}
          carried
          color={color}
          description={task.description}
          details={taskDetails(task)}
          done={done}
          onToggleDone={noop}
          title={task.title}
        />
      )}
      carried={carried}
      hourHeight={hourHeight}
    />
  );
}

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
  // Over the tray nothing is: the tray shows where a task would go, and
  // an event there goes back.
  const isDrawn = carried !== null && !carried.change.tray;
  return (
    <Animated.View
      className="absolute top-0 right-0 bottom-0 overflow-hidden"
      pointerEvents="none"
      ref={layerRef}
      style={{ left: TIME_GUTTER_WIDTH_PT }}
    >
      {isDrawn ? (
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
