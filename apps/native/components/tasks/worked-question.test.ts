/// <reference types="bun" />

import { expect, test } from "bun:test";
import type {
  TaskBlockDecoded,
  TaskSelectDecoded,
} from "@kompose/api/routers/task/contract";
import { Temporal } from "temporal-polyfill";
import { workedQuestion } from "./worked-question";

const timeZone = "America/New_York";
/** Today at noon, after a 9:00–11:00 block. */
const noon = {
  now: Temporal.ZonedDateTime.from("2026-12-13T12:00[America/New_York]"),
  timeZone,
};

function makeBlock(
  id: string,
  day: string,
  workedMinutes: number | null = null
): TaskBlockDecoded {
  return {
    durationMinutes: 120,
    id,
    startDate: Temporal.PlainDate.from(day),
    startTime: Temporal.PlainTime.from("09:00"),
    workedMinutes,
  };
}

function task(
  id: string,
  blocks: TaskBlockDecoded[],
  status: TaskSelectDecoded["status"] = "todo"
): TaskSelectDecoded {
  const instant = Temporal.Instant.from("2026-12-01T00:00:00Z");
  return {
    blocks,
    createdAt: instant,
    description: null,
    dueDate: null,
    durationMinutes: 120,
    id,
    isException: false,
    links: [],
    recurrence: null,
    seriesMasterId: null,
    startDate: Temporal.PlainDate.from("2026-12-14"),
    startTime: Temporal.PlainTime.from("09:00"),
    status,
    tags: [],
    title: id,
    updatedAt: instant,
    userId: "user",
  };
}

test("a split task with a block that ended unconfirmed asks about that block, with its length and time", () => {
  const ended = makeBlock("ended", "2026-12-13");
  const question = workedQuestion(
    [task("report", [ended, makeBlock("tomorrow", "2026-12-14")])],
    noon
  );
  expect(question?.asked.map(({ block }) => block)).toEqual([ended]);
  expect(question?.title).toBe("Count the last block (2h) as worked?");
  expect(question?.message).toEndWith(
    "Only time you confirm counts as worked."
  );
  expect(question?.message).toContain("11");
});

test("nothing is asked for a task with no unconfirmed block that has ended, or one already done", () => {
  expect(workedQuestion([task("plain", [])], noon)).toBeNull();
  expect(
    workedQuestion(
      [
        task("worked", [
          makeBlock("a", "2026-12-13", 120),
          makeBlock("b", "2026-12-14"),
        ]),
      ],
      noon
    )
  ).toBeNull();
  expect(
    workedQuestion(
      [
        task(
          "done",
          [makeBlock("a", "2026-12-13"), makeBlock("b", "2026-12-14")],
          "done"
        ),
      ],
      noon
    )
  ).toBeNull();
});

test("several tasks completed together are asked about once, for each one's block", () => {
  const question = workedQuestion(
    [
      task("one", [makeBlock("a", "2026-12-13"), makeBlock("b", "2026-12-14")]),
      task("plain", []),
      task("two", [makeBlock("c", "2026-12-12"), makeBlock("d", "2026-12-13")]),
    ],
    noon
  );
  expect(question?.asked.map(({ block }) => block.id)).toEqual(["a", "d"]);
  expect(question?.message).toStartWith("one (2h), two (2h).");
  expect(question?.title).toBe("Count the last blocks of 2 tasks as worked?");
});

test("among several tasks, one block to ask about is named by its task", () => {
  const question = workedQuestion(
    [
      task("one", [makeBlock("a", "2026-12-13"), makeBlock("b", "2026-12-14")]),
      task("plain", []),
    ],
    noon
  );
  expect(question?.title).toBe("Count the last block (2h) as worked?");
  expect(question?.message).toStartWith("one, ");
});
