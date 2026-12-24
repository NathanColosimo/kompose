import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { act, useLayoutEffect, useRef, useState } from "react";
import type { SharedValue } from "react-native-reanimated";

const Platform = { OS: "" };
mock.module("react-native", () => ({ Platform }));
const { useStillHours } = await import("./use-still-hours");

interface Shown {
  areHoursTaken?: boolean;
  place?: string;
  rowsHeight: number;
}

/** The scroll on the screen, which a scroll from React takes a while to change. */
let onScreen = 400;
/** Where 9 AM is on the screen, in each drawing. */
const hours: number[] = [];
function Calendar({ areHoursTaken = false, place = "Mon", rowsHeight }: Shown) {
  const scrollOffset = useRef(400);
  const [scroll, setScroll] = useState(400);
  const underRows = useStillHours({
    areHoursTaken,
    onScrolled: setScroll,
    place,
    rowsHeight,
    scrollOffset,
    scrollTop: { get: () => onScreen } as SharedValue<number>,
  });
  useLayoutEffect(() => {
    scrollOffset.current = scroll;
    hours.push(rowsHeight - underRows + 540 - scroll);
  });
  return null;
}

let root: { render: (tree: React.ReactNode) => void; unmount: () => void };
let nextFrame: (() => void) | undefined;
const draw = (shown: Shown) => {
  hours.length = 0;
  act(() => root.render(<Calendar {...shown} />));
  act(() => nextFrame?.());
  return new Set(hours);
};

beforeAll(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
  Reflect.set(globalThis, "requestAnimationFrame", (callback: () => void) => {
    nextFrame = callback;
  });
  Reflect.set(globalThis, "cancelAnimationFrame", () => {
    nextFrame = undefined;
  });
  root = require("react-dom/client").createRoot({
    nodeType: 9,
    addEventListener: mock(),
  });
});
afterAll(() => {
  act(() => root.unmount());
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "requestAnimationFrame");
  Reflect.deleteProperty(globalThis, "cancelAnimationFrame");
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

test.each(["ios", "android"])(
  "the hours stay in place in every drawing as the rows change (%s)",
  (os) => {
    Platform.OS = os;
    onScreen = 400;
    act(() => root.render(null));
    expect(draw({ rowsHeight: 70 })).toEqual(new Set([210]));
    expect(draw({ rowsHeight: 94 })).toEqual(new Set([210]));
    expect(draw({ rowsHeight: 112 })).toEqual(new Set([210]));
    expect(draw({ rowsHeight: 70 })).toEqual(new Set([210]));

    // Another day moves them with its rows, and so does a held block's.
    expect(draw({ place: "Tue", rowsHeight: 94 })).toEqual(new Set([234]));
    const held = { areHoursTaken: true, place: "Tue", rowsHeight: 112 };
    expect(draw(held)).toEqual(new Set([252]));
    // Let go, they don't make up for it.
    expect(draw({ ...held, areHoursTaken: false })).toEqual(new Set([252]));

    // A flick isn't thrown back to where JavaScript last heard of it.
    onScreen = 600;
    draw({ place: "Tue", rowsHeight: 136 });
    expect(hours.at(-1)).toBe(276);
  }
);
