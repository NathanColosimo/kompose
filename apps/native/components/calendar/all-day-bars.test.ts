/// <reference types="bun" />

import { expect, test } from "bun:test";
import { allDayRowLabel } from "./all-day-bars";

test("the top row names tasks only on pages that show them", () => {
  const items = {
    allDay: new Map([["Mon", []]]),
    allDayTasks: new Map([["Tue", []]]),
  };
  const monday = { key: "Mon", inView: true };
  const tuesday = { key: "Tue", inView: true };
  expect(allDayRowLabel([monday, { ...tuesday, inView: false }], items)).toBe(
    "All day"
  );
  expect(allDayRowLabel([tuesday], items)).toBe("Tasks");
  expect(allDayRowLabel([monday, tuesday], items)).toContain("tasks");
});
