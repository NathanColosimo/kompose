import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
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

const place = {
  day: gen.int(0, 14),
  minutes: gen.int(1, 1500),
  time: gen.int(0, 95),
};
const block = gen.record({ ...place, done: gen.bool() });
const blocks = gen.array(block, { maxLength: 5 });
const task = gen.record({
  ...place,
  blocks,
  repeats: gen.constantFrom("no", "no", "no", "no", "master", "occurrence"),
  time: gen.option(gen.int(0, 95), { nil: undefined }),
});

const adding = gen.record({ block: gen.record(place), task });
const splitting = gen.record({
  parts: gen.array(gen.record(place), { maxLength: 4, minLength: 2 }),
  task,
});
const changing = gen.record({
  blocks: gen.array(block, { maxLength: 5, minLength: 1 }),
  change: gen.record({
    done: gen.option(gen.bool(), { nil: undefined }),
    minutes: gen.option(gen.int(1, 1500), { nil: undefined }),
  }),
  index: gen.int(0, 4),
});
const equal = gen.record({
  ...place,
  count: gen.int(2, 4),
  minutes: gen.int(4, 120),
});
const minutes = gen.record({ blocks, minutes: gen.int(1, 1500) });
const clock = gen.record({
  done: gen.bool(),
  endedAgo: gen.int(-60, 60),
  minutes: gen.int(1, 1440),
  time: gen.int(0, 95),
  zone: gen.constantFrom(...ZONES),
});
const suggesting = gen.record({
  ...place,
  due: gen.int(0, 10),
  opens: gen.int(0, 14),
  today: gen.int(0, 14),
});

propTest(
  "a task copies its earliest open block, or its latest",
  property(blocks, taskCopiesABlock)
);
propTest(
  "adding a block keeps every other, and the task's own slot",
  property(adding, addingKeepsTheRest)
);
propTest(
  "a split writes its parts, or is refused",
  property(splitting, splittingWritesTheParts)
);
propTest(
  "changing or deleting a block leaves the others",
  property(changing, onlyThatBlockChanges)
);
propTest(
  "an equal split adds up, on consecutive days",
  property(equal, splitsAreEqual)
);
propTest("worked and total minutes add up", property(minutes, minutesAddUp));
propTest(
  "a block is unmarked from the moment it ends",
  property(clock, stateFollowsTheClock)
);
propTest(
  "the next block is suggested for the day after",
  property(suggesting, suggestsTheNextDay)
);
