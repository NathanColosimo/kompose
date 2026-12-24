import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import {
  blockState,
  blockTotalLabel,
  equalSplit,
  suggestedBlock,
} from "./task-blocks";

const date = Temporal.PlainDate.from;
const nineAm = Temporal.PlainTime.from("09:00");
const mondayNoon = Temporal.ZonedDateTime.from(
  "2026-12-14T12:00[America/New_York]"
);

test("only confirmed time counts as worked, and a block that ended unconfirmed needs confirming", () => {
  const block = (day: string, done: boolean) => ({
    done,
    durationMinutes: 60,
    id: day,
    startDate: date(day),
    startTime: nineAm,
  });
  const today = block("2026-12-14", false);
  const open = [today, block("2026-12-15", false)];
  const worked = [block("2026-12-12", true), block("2026-12-13", true)];
  const label = (blocks: (typeof today)[]) =>
    blockTotalLabel({ blocks, durationMinutes: 60 });
  expect(label([...worked, ...open])).toBe("2h of 4h worked");
  expect(label(open)).toBe("2h");
  expect(label(worked)).toBe("2h worked");
  expect(label([])).toBe("1h");
  expect(blockState(today, mondayNoon)).toBe("needsConfirming");
  expect(blockState(today, mondayNoon.with({ hour: 9, minute: 30 }))).toBe(
    "planned"
  );
});

test("Add time starts from the day after the task, or after today for a task in the past", () => {
  const slot = (day: string) => ({
    durationMinutes: 120,
    startDate: date(day),
    startTime: nineAm,
  });
  const today = mondayNoon.toPlainDate();

  expect(suggestedBlock(slot("2026-12-16"), today)).toEqual(slot("2026-12-17"));
  expect(suggestedBlock(slot("2026-12-10"), today)).toEqual(slot("2026-12-15"));

  const parent = { blocks: [], dueDate: date("2026-12-16"), startDate: null };
  expect(suggestedBlock(slot("2026-12-16"), today, parent)).toEqual(
    slot("2026-12-16")
  );
});

test("Split cuts a task into equal blocks on following days, the first taking the leftover minutes", () => {
  const blocks = equalSplit(
    { durationMinutes: 100, startDate: date("2026-12-14"), startTime: nineAm },
    3
  );

  expect(
    blocks.map((block) => [block.startDate.toString(), block.durationMinutes])
  ).toEqual([
    ["2026-12-14", 34],
    ["2026-12-15", 33],
    ["2026-12-16", 33],
  ]);
});
