/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { ownPresses, resizedRange } from "./helpers";

const zone = "America/New_York";
const at = (date: string, time: string) =>
  Temporal.PlainDateTime.from(`${date}T${time}`).toZonedDateTime(zone);
const times = (range: ReturnType<typeof resizedRange>) =>
  range && [range.start.toString(), range.end.toString()];

describe("resizedRange", () => {
  const start = at("2026-11-09", "10:00");
  const end = at("2026-11-09", "11:00");

  test("moves the dragged edge", () => {
    expect(
      times(
        resizedRange({
          direction: "end",
          end,
          start,
          target: at("2026-11-09", "11:30"),
        })
      )
    ).toEqual(times({ end: at("2026-11-09", "11:30"), start }));
    expect(
      times(
        resizedRange({
          direction: "start",
          end,
          start,
          target: at("2026-11-09", "09:15"),
        })
      )
    ).toEqual(times({ end, start: at("2026-11-09", "09:15") }));
  });

  test("keeps the item at least 15 minutes long", () => {
    expect(
      resizedRange({
        direction: "end",
        end,
        start,
        target: at("2026-11-09", "09:00"),
      })?.end.toString()
    ).toBe(at("2026-11-09", "10:15").toString());
    expect(
      resizedRange({
        direction: "start",
        end,
        start,
        target: at("2026-11-09", "11:30"),
      })?.start.toString()
    ).toBe(at("2026-11-09", "10:45").toString());
  });

  test("ignores a target on another day", () => {
    expect(
      resizedRange({
        direction: "end",
        end,
        start,
        target: at("2026-11-10", "10:00"),
      })
    ).toBeNull();
  });

  test("drags an overnight item's end on its second day", () => {
    const nightStart = at("2026-11-09", "23:00");
    const nightEnd = at("2026-11-10", "07:45");
    expect(
      times(
        resizedRange({
          direction: "end",
          end: nightEnd,
          start: nightStart,
          target: at("2026-11-10", "09:00"),
        })
      )
    ).toEqual(times({ end: at("2026-11-10", "09:00"), start: nightStart }));
    // Its start stays on the first day.
    expect(
      resizedRange({
        direction: "start",
        end: nightEnd,
        start: nightStart,
        target: at("2026-11-10", "01:00"),
      })
    ).toBeNull();
  });

  test("treats an end at midnight as the day before", () => {
    const lateStart = at("2026-11-09", "22:00");
    const midnight = at("2026-11-10", "00:00");
    expect(
      resizedRange({
        direction: "end",
        end: midnight,
        start: lateStart,
        target: at("2026-11-09", "23:00"),
      })?.end.toString()
    ).toBe(at("2026-11-09", "23:00").toString());
  });
});

test("extends an item's end to midnight", () => {
  const midnight = at("2026-11-10", "00:00");
  expect(
    resizedRange({
      direction: "end",
      end: at("2026-11-09", "23:00"),
      start: at("2026-11-09", "22:00"),
      target: midnight,
    })?.end.toString()
  ).toBe(midnight.toString());
});

describe("ownPresses", () => {
  // A row and what a press can land on: its own child, or an editor's
  // content, which is rendered elsewhere on the page (a portal).
  const child = {};
  const inEditor = {};
  const row = { contains: (other: unknown) => other === child };
  const pressesReaching = (target: object, press: object = {}) => {
    const reached: unknown[] = [];
    const listeners = ownPresses({
      onPointerDown: (event: unknown) => reached.push(event),
    });
    listeners?.onPointerDown?.({ currentTarget: row, target, ...press });
    return reached.length;
  };

  test("passes a press inside the element to its drag listener", () => {
    expect(pressesReaching(child)).toBe(1);
  });

  test("drops a press that bubbled up from an editor's portal", () => {
    expect(pressesReaching(inEditor)).toBe(0);
  });

  test("drops a Control-click, which opens the task's menu on a Mac", () => {
    expect(pressesReaching(child, { ctrlKey: true })).toBe(0);
  });

  test("drops a finger that could be scrolling, and keeps a pen", () => {
    const preventDefault = mock();
    const touch = { pointerType: "touch", preventDefault };
    let touchAction = "auto";
    globalThis.getComputedStyle = () =>
      ({ touchAction }) as CSSStyleDeclaration;
    expect(pressesReaching(child, touch)).toBe(0);
    // Or Radix would open the menu under the finger.
    expect(preventDefault).toHaveBeenCalledTimes(1);
    // A handle: the browser can't scroll from it.
    touchAction = "none";
    expect(pressesReaching(child, touch)).toBe(1);
    expect(pressesReaching(child, { pointerType: "pen" })).toBe(1);
  });
});
