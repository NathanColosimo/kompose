import type { Random } from "../../api/test/random";
import { loop } from "../../api/test/random";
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

const place = (random: Random) => ({
  day: random.int(0, 14),
  minutes: random.int(1, 1500),
  time: random.int(0, 95),
});
const block = (random: Random) => ({
  ...place(random),
  done: random.pick([true, false]),
});
const blocks = (random: Random) => random.list(0, 5, () => block(random));
const task = (random: Random) => ({
  ...place(random),
  blocks: blocks(random),
  repeats: random.pick(["no", "no", "no", "no", "master", "occurrence"]),
  time: random.maybe(() => random.int(0, 95)),
});

const adding = (random: Random) => ({
  block: place(random),
  task: task(random),
});
const splitting = (random: Random) => ({
  parts: random.list(2, 4, () => place(random)),
  task: task(random),
});
const changing = (random: Random) => ({
  blocks: random.list(1, 5, () => block(random)),
  change: {
    done: random.maybe(() => random.pick([true, false])),
    minutes: random.maybe(() => random.int(1, 1500)),
  },
  index: random.int(0, 4),
});
const equal = (random: Random) => ({
  ...place(random),
  count: random.int(2, 4),
  minutes: random.int(4, 120),
});
const minutes = (random: Random) => ({
  blocks: blocks(random),
  minutes: random.int(1, 1500),
});
const clock = (random: Random) => ({
  done: random.pick([true, false]),
  endedAgo: random.int(-60, 60),
  minutes: random.int(1, 1440),
  time: random.int(0, 95),
  zone: random.pick(ZONES),
});
const suggesting = (random: Random) => ({
  ...place(random),
  due: random.int(0, 10),
  opens: random.int(0, 14),
  today: random.int(0, 14),
});

loop(
  "a task copies its earliest open block, or its latest",
  blocks,
  taskCopiesABlock
);
loop(
  "adding a block keeps every other, and the task's own slot",
  adding,
  addingKeepsTheRest
);
loop(
  "a split writes its parts, or is refused",
  splitting,
  splittingWritesTheParts
);
loop(
  "changing or deleting a block leaves the others",
  changing,
  onlyThatBlockChanges
);
loop("an equal split adds up, on consecutive days", equal, splitsAreEqual);
loop("worked and total minutes add up", minutes, minutesAddUp);
loop(
  "a block is unmarked from the moment it ends",
  clock,
  stateFollowsTheClock
);
loop(
  "the next block is suggested for the day after",
  suggesting,
  suggestsTheNextDay
);
