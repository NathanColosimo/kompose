import { expect, test } from "bun:test";
import { parsedTask } from "@kompose/task-parser/parser";
import { parseMarkup } from "@kompose/task-parser/spans";
import { Temporal } from "temporal-polyfill";
import { taskReadingAfterEdits } from "./task-reading";

test("a cleared date and tag return to the title, a replaced duration stays out", () => {
  const { spans, text } = parseMarkup(
    "[T:Call Sam] [S:tomorrow 3pm] [M:30m] [G:#work]"
  );
  const parsed = parsedTask(
    text,
    Temporal.Now.zonedDateTimeISO(),
    spans,
    [{ id: "work", name: "Work" }],
    [-9]
  );
  const read = taskReadingAfterEdits(
    parsed,
    { startDate: null, durationMinutes: 45, tagIds: [] },
    text
  );
  expect(read.title).toBe("Call Sam tomorrow 3pm #work");
  expect(read.startTime).toBeNull();
  expect(read.tags).toEqual([]);
});
