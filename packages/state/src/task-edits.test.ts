import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { editedFields } from "./task-edits";
import type { TaskFormValues } from "./task-reading";

/** A new copy each time, as an editor's values and a list read again are. */
const trip = (): TaskFormValues => ({
  description: "- [ ] Pack\n",
  dueDate: null,
  durationMinutes: 30,
  links: [],
  recurrence: { byDay: ["MO"], freq: "WEEKLY", interval: 1 },
  startDate: Temporal.PlainDate.from("2026-11-06"),
  startTime: Temporal.PlainTime.from("09:00"),
  tagIds: ["home"],
  title: "Trip",
});

test("an editor saves only the fields edited in it", () => {
  expect(editedFields(trip(), trip()).task).toEqual({});
  expect(
    editedFields(trip(), { ...trip(), startTime: null, title: "Trip to Rome " })
  ).toEqual({
    failureMessage: "Couldn't save “Trip to Rome”",
    task: { startTime: null, title: "Trip to Rome" },
  });
  // As the Repeat form's Apply builds it again.
  const same = { interval: 1, freq: "WEEKLY", byDay: ["MO"] } as const;
  expect(
    editedFields(trip(), {
      ...trip(),
      recurrence: { ...same, byDay: [...same.byDay] },
    }).task
  ).toEqual({});
  const daily = { freq: "DAILY", interval: 1 } as const;
  expect(editedFields(trip(), { ...trip(), recurrence: daily }).task).toEqual({
    recurrence: daily,
    tagIds: ["home"],
  });
});
