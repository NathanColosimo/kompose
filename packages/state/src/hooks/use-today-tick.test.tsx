import {
  afterEach,
  beforeEach,
  expect,
  setSystemTime,
  test,
  vi,
} from "bun:test";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import {
  currentDateAtom,
  nowRequestedAtom,
  timezoneAtom,
  todayPlainDateAtom,
} from "../atoms/current-date";
import { useTodayTick } from "./use-today-tick";

let store: ReturnType<typeof createStore>;
let renderer: ReactTestRenderer;
let isHidden: boolean;
const canMoveOnWeb = (wasSuspended: boolean) => wasSuspended || isHidden;

function Harness({ isWeb }: { isWeb: boolean }) {
  useTodayTick(undefined, isWeb ? canMoveOnWeb : undefined);
  return null;
}

const minutes = (count: number) =>
  act(() => {
    vi.advanceTimersByTime(count * 60_000);
  });
/** The clock goes on while no timer runs, and the overdue one runs on return. */
function sleepUntil(time: string) {
  setSystemTime(new Date(time));
  return minutes(1);
}
const goTo = (day: string) =>
  store.set(currentDateAtom, Temporal.PlainDate.from(day));
const shown = () => store.get(currentDateAtom).toString();

/** The evening of the 22nd, with the calendar on that day. */
async function open(isWeb = false) {
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <Harness isWeb={isWeb} />
      </Provider>
    );
  });
  goTo("2026-12-22");
  await minutes(1);
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  setSystemTime(new Date("2026-12-22T23:50:00-05:00"));
  store = createStore();
  store.set(timezoneAtom, "America/New_York");
  isHidden = false;
});
afterEach(async () => {
  await act(() => renderer.unmount());
  setSystemTime();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

test("a calendar left on today is on the new today after the night", async () => {
  await open();
  await sleepUntil("2026-12-23T07:00:00-05:00");
  expect(shown()).toBe("2026-12-23");
  await sleepUntil("2026-12-24T07:00:00-05:00");
  expect(shown()).toBe("2026-12-24");
});

test("a calendar left on another day stays there, even on one that was today", async () => {
  await open();
  goTo("2026-12-28");
  await sleepUntil("2026-12-23T07:00:00-05:00");
  expect(shown()).toBe("2026-12-28");
  goTo("2026-12-22");
  await sleepUntil("2026-12-23T12:00:00-05:00");
  expect(shown()).toBe("2026-12-22");
});

test("nothing moves at midnight in front of somebody, but it does once they have left", async () => {
  await open();
  await minutes(15);
  expect(store.get(todayPlainDateAtom).toString()).toBe("2026-12-23");
  expect(shown()).toBe("2026-12-22");
  await sleepUntil("2026-12-23T07:00:00-05:00");
  expect(shown()).toBe("2026-12-23");
});

test("a hidden web tab moves by itself, so it's right before it is seen", async () => {
  await open(true);
  isHidden = true;
  await minutes(15);
  expect(shown()).toBe("2026-12-23");
});

test("the hours go to now with the day, and stay where they were on the same day", async () => {
  await open();
  // The app opens at now, once.
  expect(store.get(nowRequestedAtom)).toBe(true);
  store.set(nowRequestedAtom, false);
  await sleepUntil("2026-12-22T23:58:00-05:00");
  expect(store.get(nowRequestedAtom)).toBe(false);
  await sleepUntil("2026-12-23T07:00:00-05:00");
  expect(store.get(nowRequestedAtom)).toBe(true);
});
