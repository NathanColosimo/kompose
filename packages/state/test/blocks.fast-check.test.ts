import { test } from "bun:test";
import * as fc from "fast-check";
import {
  addingKeepsTheRest,
  minutesAddUp,
  onlyThatBlockChanges,
  splitsAreEqual,
  splittingWritesTheParts,
  stateFollowsTheClock,
  suggestsTheNextDay,
  taskCopiesABlock,
  ZONES,
} from "./blocks.rules";

const int = (min: number, max: number) => fc.integer({ max, min });
const place = { day: int(0, 14), minutes: int(1, 1500), time: int(0, 95) };
const block = fc.record({ ...place, done: fc.boolean() });
const blocks = fc.array(block, { maxLength: 5 });
const task = fc.record({
  ...place,
  blocks,
  repeats: fc.constantFrom("no", "no", "no", "no", "master", "occurrence"),
  time: fc.option(int(0, 95), { nil: undefined }),
});

const adding = fc.record({ block: fc.record(place), task });
const splitting = fc.record({
  parts: fc.array(fc.record(place), { maxLength: 4, minLength: 2 }),
  task,
});
const changing = fc.record({
  blocks: fc.array(block, { maxLength: 5, minLength: 1 }),
  change: fc.record({
    done: fc.option(fc.boolean(), { nil: undefined }),
    minutes: fc.option(int(1, 1500), { nil: undefined }),
  }),
  index: int(0, 4),
});
const equal = fc.record({ ...place, count: int(2, 4), minutes: int(4, 120) });
const minutes = fc.record({ blocks, minutes: int(1, 1500) });
const clock = fc.record({
  done: fc.boolean(),
  endedAgo: int(-60, 60),
  minutes: int(1, 1440),
  time: int(0, 95),
  zone: fc.constantFrom(...ZONES),
});
const suggesting = fc.record({
  ...place,
  due: int(0, 10),
  opens: int(0, 14),
  today: int(0, 14),
});

test("a task copies its earliest open block, or its latest", () => {
  fc.assert(fc.property(blocks, taskCopiesABlock));
});
test("adding a block keeps every other, and the task's own slot", () => {
  fc.assert(fc.property(adding, addingKeepsTheRest));
});
test("a split writes its parts, or is refused", () => {
  fc.assert(fc.property(splitting, splittingWritesTheParts));
});
test("changing or deleting a block leaves the others", () => {
  fc.assert(fc.property(changing, onlyThatBlockChanges));
});
test("an equal split adds up, on consecutive days", () => {
  fc.assert(fc.property(equal, splitsAreEqual));
});
test("worked and total minutes add up", () => {
  fc.assert(fc.property(minutes, minutesAddUp));
});
test("a block is unmarked from the moment it ends", () => {
  fc.assert(fc.property(clock, stateFollowsTheClock));
});
test("the next block is suggested for the day after", () => {
  fc.assert(fc.property(suggesting, suggestsTheNextDay));
});
