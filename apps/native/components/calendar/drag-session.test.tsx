import { beforeEach, expect, mock, test } from "bun:test";
import type { ReactElement } from "react";
import type { SharedValue } from "react-native-reanimated";
import type { BlockChange } from "./block-drag";
import type { DragSession, Grab } from "./drag-session";

// The native workspace ships React DOM without its optional type package.
const render: (tree: ReactElement) => string =
  require("react-dom/server").renderToStaticMarkup;

function shared<Value>(first: Value) {
  let value = first;
  const set = (next: Value) => {
    value = next;
  };
  return { get: () => value, set } as SharedValue<Value>;
}

const GRID = { height: 700, pageX: 0, pageY: 180, width: 416 };
let onFrame: (info: { timeSincePreviousFrame: number }) => void;
let scrollTop: SharedValue<number>;

mock.module("react-native-reanimated", () => ({
  cubicBezier: () => null,
  Easing: { bezier: () => null },
  measure: () => GRID,
  scrollTo: (_grid: unknown, _x: number, y: number) => scrollTop.set(y),
  useAnimatedStyle: () => ({}),
  useDerivedValue: () => shared(0),
  useFrameCallback: (callback: typeof onFrame) => {
    onFrame = callback;
    return { setActive: () => undefined };
  },
  useReducedMotion: () => false,
  useSharedValue: shared,
  withTiming: (to: number) => to,
}));
mock.module("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 80 }),
}));
mock.module("react-native-worklets", () => ({
  scheduleOnRN: (run: (...given: unknown[]) => void, ...given: unknown[]) =>
    run(...given),
  scheduleOnUI: (run: () => void) => run(),
}));
mock.module("./day-strip", () => ({ LANDED_PT: 4, TIME_GUTTER_WIDTH_PT: 56 }));
mock.module("./time-grid", () => ({ furthestScrollTop: () => 820 }));
mock.module("./today-button", () => ({
  useBesideTabBar: () => ({ bottom: 0, side: 6, size: 48 }),
}));
const { useDragSession } = await import("./drag-session");

let session: DragSession;
let turnedTo: SharedValue<number>;

/** Three days of 120 points, an hour 60 points tall, scrolled to noon. */
function Grid() {
  session = useDragSession({
    active: true,
    hourHeight: 60,
    layerRef: null as never,
    pager: {
      count: 3,
      dayWidth: 120,
      originDay: shared(0),
      position: turnedTo,
      rest: turnedTo,
      slide: () => undefined,
    },
    scrollRef: null as never,
    scrollTop,
    trayHeight: shared(0),
    viewportHeight: shared(GRID.height),
  });
  return null;
}

const frames = (count: number) => {
  for (let drawn = 0; drawn < count; drawn += 1) {
    onFrame({ timeSincePreviousFrame: 16 });
  }
};

/** A finger holds a block that is on from `start` to `end` (hours) on the middle day, and lets go where `then` left it. */
function hold(
  {
    end,
    part = "body",
    start,
  }: { end: number; part?: Grab["part"]; start: number },
  finger: { x: number; y: number },
  then: (moveTo: (x: number, y: number) => void) => void
) {
  let saved: BlockChange | undefined;
  session.listen({
    onDrop: (change) => {
      saved = change;
    },
    onStep: () => undefined,
  });
  const frame = { height: (end - start) * 60, left: 0, top: 0, width: 110 };
  session.grab(
    {
      by: "finger",
      endMinutes: end * 60,
      fromRow: false,
      height: frame.height,
      hours: frame,
      minHeight: 20,
      part,
      row: frame,
      rowDay: 0,
      startMinutes: start * 60,
    },
    finger,
    176
  );
  frames(5);
  then((x, y) => {
    session.move(part, { x, y });
    frames(5);
  });
  session.release(part, false);
  return saved;
}

const still = { allDay: false, days: 0, lengthen: 0, minutes: 0 };
const middle = { x: 230, y: 400 };
/** On a block that starts at 10 PM, just above the tab bar. */
const low = { x: 230, y: 785 };

beforeEach(() => {
  scrollTop = shared(12 * 60);
  turnedTo = shared(0);
  render(<Grid />);
});

test("a resting finger moves nothing, wherever its block is and whatever the page does", () => {
  const rest = (moveTo: (x: number, y: number) => void) => {
    moveTo(middle.x + 3, middle.y - 4);
    turnedTo.set(1);
    frames(5);
  };
  // Its start is four hours above the grid.
  expect(hold({ end: 17, start: 8 }, middle, rest)).toEqual(still);
  const nothing = () => undefined;
  expect(hold({ end: 23, start: 22 }, low, nothing)).toEqual(still);
  expect(hold({ end: 23, part: "start", start: 22 }, low, nothing)).toEqual(
    still
  );
  // The grid says it is scrolled further than it can be.
  scrollTop.set(1000);
  expect(hold({ end: 23, start: 22 }, middle, nothing)).toEqual(still);
});

test("a block taken partly out of view goes as far as the finger", () => {
  const by = (minutes: number) => ({ ...still, minutes });
  const long = { end: 17, start: 8 };
  expect(hold(long, middle, (to) => to(230, 460))).toEqual(by(60));
  expect(hold(long, middle, (to) => to(230, 340))).toEqual(by(-60));
  expect(hold({ end: 23, start: 22 }, low, (to) => to(230, 725))).toEqual(
    by(-60)
  );
});

test("a block carried away and back to where it was taken stays there", () => {
  const back = (moveTo: (x: number, y: number) => void) => {
    moveTo(350, 460);
    moveTo(middle.x + 2, middle.y);
  };
  expect(hold({ end: 15, start: 14 }, middle, back)).toEqual(still);
});
