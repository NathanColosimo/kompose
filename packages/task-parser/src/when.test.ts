import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { readTime } from "./when";

const read = (text: string, after?: string) =>
  readTime(text, after ? Temporal.PlainTime.from(after) : undefined)?.toString({
    smallestUnit: "minute",
  }) ?? null;

test.each([
  ["310pm", "15:10"],
  ["15:10", "15:10"],
  ["3.10", "15:10"],
  ["3 10 pm", "15:10"],
  ["9", "09:00"],
  ["13", "13:00"],
  ["0:15", "00:15"],
  ["12am", "00:00"],
  ["noon", "12:00"],
  ["quarter to five", "16:45"],
  ["10 to 5", "16:50"],
  ["9,30", "09:30"],
  ["15 : 10", "15:10"],
])("reads %p in a time field", (text, time) => {
  expect(read(text)).toBe(time);
});

test("reads a time while its last digit is still to come", () => {
  expect(["3", "31", "310"].map((text) => read(text))).toEqual([
    "15:00",
    "15:10",
    "15:10",
  ]);
  expect(["15.", "15.1", "15.10"].map((text) => read(text))).toEqual([
    "15:00",
    "15:10",
    "15:10",
  ]);
});

test.each(["9-30", "15:10pm", "25:00", "9:60"])(
  "doesn't take the half it can read of %p",
  (text) => {
    expect(read(text)).toBeNull();
  }
);

test.each(["", "abc", "tomorrow", "fri 3pm", "3pm-4pm", "in 2 hours", "99"])(
  "finds no time in %p",
  (text) => {
    expect(read(text)).toBeNull();
  }
);

test("reads an end as the next such time after the start", () => {
  expect(read("9", "20:00")).toBe("21:00");
  expect(read("3", "01:00")).toBe("03:00");
  expect(read("5", "09:00")).toBe("17:00");
  expect(read("9am", "20:00")).toBe("09:00");
});
