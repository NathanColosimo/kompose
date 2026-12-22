import { expect, test } from "bun:test";
import { parseDuration } from "./duration";

test.each([
  ["45", 45],
  ["30-minute", 30],
  ["1.5 hrs", 90],
  ["1 hr 15 min", 75],
  ["1:30", 90],
  ["an hour", 60],
  ["fourteen minutes", 14],
  ["an hour and a half", 90],
  ["two-and-a-half hours", 150],
  ["a couple of hours", 120],
  ["2-3 hours", 120],
  ["one or two hours", 60],
  ["90 minutes to an hour", 60],
  ["1 hour 15 to 20 min", 75],
  ["1 day 3 to 4 hours", 1620],
  ["1h45 to 2h05", 105],
  ["1:15 to 1:45", 75],
  ["twenty-five to thirty minutes", 25],
  ["three-quarters of an hour", 45],
  ["1¾ hours", 105],
  ["1½ of a day", 2160],
  ["2 hours and ½", 150],
  ["2 1/2 hours", 150],
  ["constructor 2 hours", 120],
  ["half a mile", null],
  ["", null],
])("%p is %p minutes", (phrase, minutes) => {
  expect(parseDuration(phrase)).toBe(minutes);
});
