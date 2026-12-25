import { afterEach, expect, jest, test } from "bun:test";
import { useAtomValue } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { nowZonedDateTimeAtom } from "../atoms/current-date";
import type { SubscribeToResume } from "./use-today-tick";
import { useTodayTick } from "./use-today-tick";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let renderer: ReactTestRenderer | undefined;
let time: string;

afterEach(async () => {
  await act(() => renderer?.unmount());
  jest.useRealTimers();
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

function Clock({ onResume }: { onResume?: SubscribeToResume }) {
  useTodayTick(onResume);
  time = useAtomValue(nowZonedDateTimeAtom)
    .toPlainTime()
    .toString({ smallestUnit: "minute" });
  return null;
}

test("the time changes with the clock's minute, not a minute after opening", async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 24, 9, 24, 50) });
  await act(() => {
    renderer = create(<Clock />);
  });
  expect(time).toBe("09:24");
  await act(() => {
    jest.advanceTimersByTime(10_000);
  });
  expect(time).toBe("09:25");
  await act(() => {
    jest.advanceTimersByTime(60_000);
  });
  expect(time).toBe("09:26");
});

test("waking from sleep puts the time back on the clock's minute", async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 24, 9, 24, 10) });
  const wake = jest.fn<() => void>();
  const onResume: SubscribeToResume = (refresh) => {
    wake.mockImplementation(refresh);
    return jest.fn();
  };
  await act(() => {
    renderer = create(<Clock onResume={onResume} />);
  });
  jest.setSystemTime(new Date(2026, 11, 24, 10, 0, 50));
  await act(() => wake());
  expect(time).toBe("10:00");
  await act(() => {
    jest.advanceTimersByTime(10_000);
  });
  expect(time).toBe("10:01");
});
