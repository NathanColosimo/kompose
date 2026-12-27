import type { Choice, Gen } from "@anomaly/tear/mbt";
import { assert, g, generated, host, test } from "@anomaly/tear/mbt";
import { account } from "./support";
import type {
  Action,
  Answer,
  Call,
  Model,
  SeenTask,
  Target,
} from "./tasks.model";
import {
  applies,
  difference,
  emptyModel,
  judge,
  readTasks,
  send,
  targetOf,
} from "./tasks.model";

type Api = Awaited<ReturnType<typeof account>>["api"];
interface Request {
  action: Action;
  /** Which of the account's sessions sends it. */
  session: number;
  target: Target;
}

/** An account of its own for each trial, signed in twice. */
const api = host<Api[], Request, Answer, SeenTask[]>({
  act: (sessions, { action, session, target }) =>
    send(sessions[session] as Api, action, target),
  observe: (sessions) => readTasks(sessions[0] as Api),
  async open() {
    const first = await account();
    const second = await account(first.email);
    return [first.api, second.api];
  },
});

const date = g.element([
  "2027-03-01",
  "2027-03-02",
  "2027-03-03",
  "2027-03-04",
]);
const time = g.element(["09:00:00", "15:00:00"]);
const pick = g.int(0, 5);
const scope = g.element(["this", "following"]);
const title = g.element(["A", "B", "AB"]);
const pattern = g.object({ count: g.int(1, 4), interval: g.int(1, 2) });

/** Those always possible come first: a replay counts by place in this list. */
const actions: {
  [Op in Action["op"]]: [
    weight: number,
    fields: Gen<Extract<Action, { op: Op }>>,
  ];
} = {
  create: [
    4,
    g.object({
      due: g.option(date),
      op: "create",
      repeat: g.option(pattern),
      start: g.option(date),
      time: g.option(time),
      title,
    }),
  ],
  list: [
    2,
    g.object({
      done: g.option(g.bool()),
      from: g.option(date),
      op: "list",
      query: g.option(g.element(["A", "B"])),
      to: g.option(date),
    }),
  ],
  addBlock: [
    3,
    g.object({
      op: "addBlock",
      pick,
      start: date,
      time: g.element(["12:00:00", "18:00:00"]),
    }),
  ],
  clearStart: [1, g.object({ op: "clearStart", pick })],
  complete: [3, g.object({ done: g.bool(), op: "complete", pick, scope })],
  delete: [2, g.object({ op: "delete", pick, scope })],
  edit: [
    4,
    g.object({
      change: g.oneOf(
        g.object({ title }),
        g.object({ start: date }),
        g.object({ time: g.option(time) })
      ),
      op: "edit",
      pick,
      scope,
    }),
  ],
  repeat: [2, g.object({ op: "repeat", pattern, pick })],
  setDue: [1, g.object({ due: g.option(date), op: "setDue", pick })],
  deleteBlock: [1, g.object({ block: pick, op: "deleteBlock", pick })],
  finishBlock: [
    2,
    g.object({ block: pick, done: g.bool(), op: "finishBlock", pick }),
  ],
  moveBlock: [2, g.object({ block: pick, op: "moveBlock", pick, start: date })],
};

interface State {
  /** The calls of this step that have been answered. */
  calls: Call[];
  model: Model;
  sent: number;
}

const tasks = (id: string, concurrency?: number) =>
  test<Action, State, { api: typeof api }>({
    act(w, action) {
      const session = w.state.sent;
      w.state.sent += 1;
      w.hosts.api.send({
        action,
        session,
        target: targetOf(w.state.model, action),
      });
    },
    choices: ({ state: { model } }): Choice<Action>[] =>
      Object.entries(actions)
        .filter(([op]) => applies(model, op as Action["op"]))
        .map(([op, [weight, fields]]) =>
          generated<Action>(op, fields as Gen<Action>, weight)
        ),
    concurrency,
    hosts: { api },
    id,
    maxSteps: 12,
    reply(w, { action: { action, target } }, answer) {
      w.state.calls.push({ action, answer: answer as Answer, target });
      if (w.state.calls.length < w.state.sent) {
        return;
      }
      const { actual, expected, learned } = judge(
        w.state.model,
        w.state.calls,
        w.snapshots.api
      );
      // Named by the actions: tear takes failures with one name as one bug.
      const ops = w.state.calls.map(({ action: { op } }) => op).sort();
      const wrong = difference(actual, expected);
      assert(wrong === "", `after ${ops.join(" and ")}`, wrong);
      w.state = { calls: [], model: learned, sent: 0 };
    },
    state: () => ({ calls: [], model: emptyModel(), sent: 0 }),
  });

export const oneByOne = tasks("tasks-one-by-one");
export const atOnce = tasks("tasks-at-once", 2);
