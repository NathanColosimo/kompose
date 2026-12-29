import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { account } from "./support";
import type { Action } from "./tasks.model";
import {
  applies,
  emptyModel,
  judge,
  knownRace,
  knownWrong,
  readTasks,
  send,
  targetOf,
} from "./tasks.model";

type Api = Awaited<ReturnType<typeof account>>["api"];

/** One action, or two sent at the same moment by two sessions. */
class Step
  implements fc.AsyncCommand<{ model: ReturnType<typeof emptyModel> }, Api[]>
{
  readonly actions: Action[];
  constructor(...actions: Action[]) {
    this.actions = actions;
  }
  check({ model }: { model: ReturnType<typeof emptyModel> }) {
    return this.actions.every(({ op }) => applies(model, op));
  }
  async run(state: { model: ReturnType<typeof emptyModel> }, sessions: Api[]) {
    const { model } = state;
    const planned = this.actions
      .map((action) => ({ action, target: targetOf(model, action) }))
      .filter(({ action, target }) => !knownWrong(model, action, target));
    const [one, two] = planned;
    if (one && two && knownRace(model, one, two)) {
      planned.pop();
    }
    if (planned.length === 0) {
      return;
    }
    const calls = await Promise.all(
      planned.map(async ({ action, target }, session) => ({
        action,
        answer: await send(sessions[session] as Api, action, target),
        target,
      }))
    );
    const { actual, expected, learned } = judge(
      model,
      calls,
      await readTasks(sessions[0] as Api)
    );
    expect(actual).toEqual(expected);
    state.model = learned;
  }
  toString() {
    return this.actions.map((action) => JSON.stringify(action)).join(" | ");
  }
}

const date = fc.constantFrom(
  "2027-03-01",
  "2027-03-02",
  "2027-03-03",
  "2027-03-04"
);
const time = fc.constantFrom("09:00:00", "15:00:00");
const pick = fc.nat(5);
const scope = fc.constantFrom("this" as const, "following" as const);
const title = fc.constantFrom("A", "B", "AB");
const pattern = fc.record({
  count: fc.integer({ max: 4, min: 1 }),
  interval: fc.integer({ max: 2, min: 1 }),
});
// Null half the time: null has weight 1 and the value `freq` minus 1.
const orNull = <T>(value: fc.Arbitrary<T>) => fc.option(value, { freq: 2 });

const weighted: [weight: number, action: fc.Arbitrary<Action>][] = [
  [
    4,
    fc.record({
      due: orNull(date),
      op: fc.constant("create" as const),
      repeat: orNull(pattern),
      start: orNull(date),
      time: orNull(time),
      title,
    }),
  ],
  [
    2,
    fc.record({
      done: orNull(fc.boolean()),
      from: orNull(date),
      op: fc.constant("list" as const),
      query: orNull(fc.constantFrom("A", "B")),
      to: orNull(date),
    }),
  ],
  [
    3,
    fc.record({
      op: fc.constant("addBlock" as const),
      pick,
      start: date,
      time: fc.constantFrom("12:00:00", "18:00:00"),
    }),
  ],
  [1, fc.record({ op: fc.constant("clearStart" as const), pick })],
  [
    3,
    fc.record({
      done: fc.boolean(),
      op: fc.constant("complete" as const),
      pick,
      scope,
    }),
  ],
  [2, fc.record({ op: fc.constant("delete" as const), pick, scope })],
  [
    4,
    fc.record({
      change: fc.oneof(
        fc.record({ title }),
        fc.record({ start: date }),
        fc.record({ time: orNull(time) })
      ),
      op: fc.constant("edit" as const),
      pick,
      scope,
    }),
  ],
  [2, fc.record({ op: fc.constant("repeat" as const), pattern, pick })],
  [
    1,
    fc.record({ due: orNull(date), op: fc.constant("setDue" as const), pick }),
  ],
  [
    1,
    fc.record({ block: pick, op: fc.constant("deleteBlock" as const), pick }),
  ],
  [
    2,
    fc.record({
      block: pick,
      done: fc.boolean(),
      op: fc.constant("finishBlock" as const),
      pick,
    }),
  ],
  [
    2,
    fc.record({
      block: pick,
      op: fc.constant("moveBlock" as const),
      pick,
      start: date,
    }),
  ],
];
// `fc.commands` draws evenly from a list, so a weight is a repeat.
const single = weighted.flatMap(([weight, action]) =>
  Array.from({ length: weight }, () => action.map((one) => new Step(one)))
);
const any = fc.oneof(
  ...weighted.map(([weight, arbitrary]) => ({ arbitrary, weight }))
);
const pair = fc.tuple(any, any).map(([one, two]) => new Step(one, two));

/** A replay: FC_SEED, FC_PATH and FC_REPLAY_PATH from the failure's report. */
const { FC_NO_SHRINK, FC_PATH, FC_REPLAY_PATH, FC_RUNS, FC_SEED } = process.env;

const run = (steps: fc.Arbitrary<Step>[], twice: boolean) =>
  fc.assert(
    fc.asyncProperty(
      fc.commands(steps, {
        // Most commands before the first create, and on blocks, are skipped: 36
        // drawn come to about 11 run, near the 12 of tasks.tear.ts.
        maxCommands: 36,
        replayPath: FC_REPLAY_PATH,
        size: "max",
      }),
      (commands) =>
        fc.asyncModelRun(async () => {
          const { api, email } = await account();
          const real = twice ? [api, (await account(email)).api] : [api];
          // Opens a connection for each, or the first two calls wouldn't overlap.
          await Promise.all(real.map(readTasks));
          return { model: { model: emptyModel() }, real };
        }, commands)
    ),
    {
      endOnFailure: FC_NO_SHRINK === "1",
      numRuns: Number(FC_RUNS ?? 100),
      ...(FC_SEED && { seed: Number(FC_SEED) }),
      ...(FC_PATH && { path: FC_PATH }),
    }
  );

test("any sequence of task actions", () => run(single, false), 600_000);

test(
  "any sequence of task actions, two of them at once",
  // As many pairs as single steps, as tear draws them.
  () => run([...single, ...single.map(() => pair)], true),
  600_000
);
