import { taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task } from "@kompose/api/routers/task/contract";
import { eventReply } from "@kompose/google-cal/event-guests";
import { eventTitle } from "@kompose/google-cal/event-title";
import { timezoneAtom } from "@kompose/state/atoms/current-date";
import type { GoogleEventSource } from "@kompose/state/day-items";
import { minutesFromMidnight } from "@kompose/state/day-items";
import { formatTimeRange } from "@kompose/state/temporal-utils";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { AnimatedRef } from "react-native-reanimated";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { ALL_DAY_BAR_PT } from "./all-day-bars";
import { carriedSegment } from "./block-drag";
import {
  AllDayBlock,
  AllDayTaskBlock,
  EventCard,
  eventDetails,
  LIFTED_OPACITY,
  LiftedCard,
  TaskCard,
  TimeTag,
  useCalendarTextScale,
} from "./calendar-blocks";
import type { Carried } from "./carry";
import { carriedAtom } from "./carry";
import { blockFrame, useGoogleEventColors } from "./day-column";
import { TIME_GUTTER_WIDTH_PT } from "./day-strip";
import { useGridDrag } from "./drag-session";

const noop = () => undefined;

interface CardShape extends ReturnType<typeof blockFrame> {
  lifted: boolean;
  width: number;
}

/** The card from the grid's top down, so its title shows and the all-day row does. */
function CardInGrid({
  children,
  shift,
}: {
  children: ReactNode;
  /** How far under the block's place the card is drawn. */
  shift: number;
}) {
  const { carriedAbove } = useGridDrag();
  const style = useAnimatedStyle(() => ({
    top: Math.max(carriedAbove.get() - shift, 0),
  }));
  return (
    // A block's ring in the page colour, as on the grid.
    <Animated.View
      className="bg-background absolute right-0 bottom-0 left-0 rounded-md p-px"
      style={style}
    >
      {children}
    </Animated.View>
  );
}

function CarriedShape({
  bar,
  block,
  carried: { change, dropped, from, hours, what },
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
  // oxlint-disable-next-line react/set-state-in-effect -- It needs both draws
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
        <TimeTag
          blockHeight={ALL_DAY_BAR_PT * scale}
          label={"task" in what ? "No time" : "All day"}
        />
      </>
    );
  }
  // Tasks reload from local times. Events retain their offset in a repeated hour.
  const offset = "task" in what ? "ignore" : "prefer";
  const piece = carriedSegment(from, change, timeZone, offset);
  if (!piece) {
    return null;
  }
  const frame = blockFrame(piece, hourHeight);
  const height = Math.max(frame.height, hours.minHeight ?? 0);
  // The layer moves the grabbed piece. More of an overnight block may now be above it.
  const original = "day" in from ? 0 : minutesFromMidnight(from.segmentStart);
  const delta =
    minutesFromMidnight(piece.segmentStart) - original - change.minutes;
  const shift = (delta * hourHeight) / 60;
  return (
    <View
      className="absolute right-0 left-0"
      style={{ top: shift, bottom: hours.height - height - shift }}
    >
      <CardInGrid shift={shift}>
        {block({ ...frame, height, lifted, width: hours.width })}
      </CardInGrid>
      <TimeTag
        blockHeight={height}
        label={formatTimeRange(piece.start, piece.end)}
        top={frame.top}
      />
    </View>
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
  worked,
}: {
  carried: Carried;
  hourHeight: number;
  task: Task;
  worked: boolean | undefined;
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
          done={done}
          onToggleDone={noop}
          title={task.title}
          worked={worked}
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
}: {
  hourHeight: number;
  layerRef: AnimatedRef<Animated.View>;
}) {
  const { carriedStyle: style } = useGridDrag();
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
      {/* Mounted while it is empty too. Reanimated places a new view with the
          style of the hook's first render, so in a view changed to since then
          the block was elsewhere for a frame. */}
      <Animated.View
        style={[{ opacity: LIFTED_OPACITY, position: "absolute" }, style]}
      >
        {isDrawn && "source" in carried.what ? (
          <CarriedEvent
            carried={carried}
            hourHeight={hourHeight}
            source={carried.what.source}
          />
        ) : null}
        {isDrawn && "task" in carried.what ? (
          <CarriedTask
            carried={carried}
            hourHeight={hourHeight}
            task={carried.what.task}
            worked={carried.what.block?.done}
          />
        ) : null}
      </Animated.View>
    </Animated.View>
  );
}
