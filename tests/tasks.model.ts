import type { AppRouterClient } from "@kompose/api/routers/index";
import { taskSchema } from "@kompose/api/routers/task/contract";
import { ORPCError } from "@orpc/client";

/**
 * What an account's tasks should be after each action, said as simply as it
 * can be. Both generated suites use it: tasks.tear.ts and
 * tasks.commands.test.ts. Dates and times are the API's own text, which sorts.
 */

interface ModelBlock {
  done: boolean;
  /** Null until the server's answer has been read. */
  id: string | null;
  minutes: number;
  start: string;
  time: string;
}

interface ModelTask {
  blocks: ModelBlock[];
  /** When it was done, as the server first gave it; "now" until then. */
  doneAt: string | null;
  due: string | null;
  id: string | null;
  /** The day its series is counted from. */
  leads: boolean;
  minutes: number;
  /** Changed on its own, so a new pattern leaves it where it is. */
  ownEdit: boolean;
  series: number | null;
  start: string | null;
  time: string | null;
  title: string;
}

export interface Model {
  /** The pattern of each series, by its number. */
  patterns: string[];
  tasks: ModelTask[];
}

export const emptyModel = (): Model => ({ patterns: [], tasks: [] });

type Scope = "this" | "following";
interface Pattern {
  count: number;
  interval: number;
}

/** `pick` and `block` count into what exists at the time, and wrap around. */
export type Action =
  | {
      op: "create";
      title: string;
      start: string | null;
      time: string | null;
      due: string | null;
      repeat: Pattern | null;
    }
  | {
      op: "edit";
      pick: number;
      scope: Scope;
      change: { title: string } | { start: string } | { time: string | null };
    }
  | { op: "setDue"; pick: number; due: string | null }
  | { op: "clearStart"; pick: number }
  | { op: "complete"; pick: number; done: boolean; scope: Scope }
  | { op: "repeat"; pick: number; pattern: Pattern }
  | { op: "delete"; pick: number; scope: Scope }
  | { op: "addBlock"; pick: number; start: string; time: string }
  | { op: "finishBlock"; pick: number; block: number; done: boolean }
  | { op: "moveBlock"; pick: number; block: number; start: string }
  | { op: "deleteBlock"; pick: number; block: number }
  | {
      op: "list";
      done: boolean | null;
      from: string | null;
      to: string | null;
      query: string | null;
    };

export type Outcome = "ok" | "NOT_FOUND" | "BAD_REQUEST";
export interface Target {
  blockId: string;
  taskId: string;
}

const pickable = (model: Model, op: Action["op"]) =>
  op === "finishBlock" || op === "moveBlock" || op === "deleteBlock"
    ? model.tasks.filter((task) => task.blocks.length > 0)
    : model.tasks;

/** Whether there is anything for the action to act on. */
export const applies = (model: Model, op: Action["op"]) =>
  op === "create" || op === "list" || pickable(model, op).length > 0;

/** The task and block an action means, by the server's IDs. */
export function targetOf(model: Model, action: Action): Target {
  if (!("pick" in action)) {
    return { blockId: "", taskId: "" };
  }
  const tasks = pickable(model, action.op);
  const task = tasks[action.pick % tasks.length];
  const block =
    "block" in action && task
      ? task.blocks[action.block % task.blocks.length]
      : undefined;
  return { blockId: block?.id ?? "", taskId: task?.id ?? "" };
}

/**
 * Real bug 1: a new pattern on a day without a date answers "ok", lays out no
 * days, and is still saved, so later saves of the series go wrong too. Leave
 * the call out, or its effects have to be followed for the rest of the run.
 */
export const knownWrong = (model: Model, action: Action, target: Target) =>
  action.op === "repeat" &&
  model.tasks.some(
    ({ id, series, start }) =>
      id === target.taskId && series !== null && start === null
  );

/**
 * Whether two calls at the same moment are known to go wrong today. The server
 * reads a task, decides, then writes, with no transaction, so on one task or
 * one series the second call can decide from what the first has since changed.
 * Leave such a pair out, or every run fails on it.
 */
export function knownRace(
  model: Model,
  one: { action: Action; target: Target },
  two: { action: Action; target: Target }
) {
  const [first, second] = [one, two].map(({ target }) =>
    model.tasks.find(({ id }) => id === target.taskId)
  );
  if (
    !(first && second) ||
    (first !== second &&
      (first.series === null || first.series !== second.series))
  ) {
    return false;
  }
  const actions = [one.action, two.action];
  const has = (...ops: Action["op"][]) =>
    actions.some(({ op }) => ops.includes(op));
  const movesDates = (action: Action) =>
    action.op === "clearStart" ||
    action.op === "setDue" ||
    (action.op === "edit" && !("title" in action.change));
  return (
    has("repeat", "delete") ||
    (has("addBlock") &&
      actions.every(
        (action) => action.op === "addBlock" || movesDates(action)
      )) ||
    actions.every(({ op }) => op === "addBlock" || op === "complete") ||
    (actions.every(({ op }) => ["clearStart", "edit", "setDue"].includes(op)) &&
      actions.some(movesDates) &&
      actions.some(
        (action) => action.op === "edit" && action.scope === "following"
      ))
  );
}

// ---------------------------------------------------------------- the rules

const DAY = 86_400_000;
const plusDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) =>
  (Date.parse(to) - Date.parse(from)) / DAY;

const minuteOf = (clock: string) =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const plusMinutes = (clock: string, minutes: number) => {
  const total = (minuteOf(clock) + minutes + 1440) % 1440;
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(total / 60))}:${two(total % 60)}:00`;
};

const patternDays = (start: string, { count, interval }: Pattern) =>
  Array.from({ length: count }, (_, index) =>
    plusDays(start, index * interval)
  );

const patternText = ({ count, interval }: Pattern) => `${count}/${interval}`;

/** This task and the later ones of its series; without a date, only itself. */
const fromHereOn = (model: Model, task: ModelTask) =>
  model.tasks.filter(
    (other) =>
      other === task ||
      (task.series !== null &&
        other.series === task.series &&
        task.start !== null &&
        other.start !== null &&
        other.start >= task.start)
  );

/** A task with blocks shows its earliest open one, or its last once all are done. */
function showBlocks(task: ModelTask) {
  task.blocks.sort(
    (a, b) =>
      a.start.localeCompare(b.start) ||
      a.time.localeCompare(b.time) ||
      Number(a.done) - Number(b.done)
  );
  const shown = task.blocks.find((block) => !block.done) ?? task.blocks.at(-1);
  if (shown) {
    task.start = shown.start;
    task.time = shown.time;
    task.minutes = shown.minutes;
  }
}

/** Adds the other days of a pattern that `task` starts. */
function addDays(model: Model, task: ModelTask, dates: string[]) {
  for (const date of dates) {
    model.tasks.push({
      ...task,
      blocks: [],
      doneAt: null,
      due:
        task.due &&
        task.start &&
        plusDays(date, daysBetween(task.start, task.due)),
      id: null,
      leads: false,
      ownEdit: false,
      start: date,
    });
  }
}

/** Changes `model` as the action should, and says how the server should answer. */
export function apply(model: Model, action: Action, target: Target): Outcome {
  if (action.op === "list") {
    return "ok";
  }
  if (action.op === "create") {
    if (action.repeat && !action.start) {
      return "BAD_REQUEST";
    }
    const task: ModelTask = {
      blocks: [],
      doneAt: null,
      due: action.due,
      id: null,
      leads: false,
      minutes: 30,
      ownEdit: false,
      series: null,
      start: action.start,
      time: action.time,
      title: action.title,
    };
    model.tasks.push(task);
    if (action.repeat && action.start) {
      task.series = model.patterns.push(patternText(action.repeat)) - 1;
      task.leads = true;
      addDays(model, task, patternDays(action.start, action.repeat).slice(1));
    }
    return "ok";
  }

  const task = model.tasks.find(({ id }) => id === target.taskId);
  if (!task) {
    return action.op === "delete" ? "ok" : "NOT_FOUND";
  }
  const block = task.blocks.find(({ id }) => id === target.blockId);

  switch (action.op) {
    case "edit": {
      const { change } = action;
      if (!("title" in change) && task.blocks.length > 0) {
        return "BAD_REQUEST";
      }
      const tasks =
        action.scope === "following" ? fromHereOn(model, task) : [task];
      // Later days move by as much as this one did.
      const { due, start, time } = task;
      for (const each of tasks) {
        if ("title" in change) {
          each.title = change.title;
        } else if ("time" in change) {
          // Nothing changed here, so nothing does later.
          if (change.time === time) {
            break;
          }
          if (each === task || change.time === null || time === null) {
            each.time = change.time;
          } else if (each.time !== null) {
            each.time = plusMinutes(
              each.time,
              minuteOf(change.time) - minuteOf(time)
            );
          }
        } else if (each === task || start === null) {
          each.start = change.start;
        } else if (each.start !== null) {
          each.start = plusDays(each.start, daysBetween(start, change.start));
        }
        // Real bug 3: later days take the due date's distance from this day.
        // Their own is lost, and when this one has none, theirs stay behind.
        // Each should move by as much as its start.
        if (
          "start" in change &&
          task.series !== null &&
          action.scope === "following" &&
          start &&
          start !== change.start &&
          due &&
          each.start
        ) {
          each.due = plusDays(each.start, daysBetween(start, due));
        }
      }
      task.ownEdit ||= action.scope === "this" || start === null;
      return "ok";
    }
    case "setDue":
      task.due = action.due;
      task.ownEdit = true;
      return "ok";
    case "clearStart":
      if (task.blocks.length > 0) {
        return "BAD_REQUEST";
      }
      task.start = null;
      task.ownEdit = true;
      return "ok";
    case "complete":
      // Whatever the scope, only this day is done.
      if (action.done !== (task.doneAt !== null)) {
        task.doneAt = action.done ? "now" : null;
        task.ownEdit = true;
      }
      task.ownEdit ||= action.scope === "this";
      return "ok";
    case "repeat": {
      if (task.blocks.length > 0) {
        return "BAD_REQUEST";
      }
      const pattern = patternText(action.pattern);
      // Real bug 4: the pattern is kept on the first day only. Once that day is
      // deleted, saving the same pattern again lays the days out anew.
      const known = model.tasks.some(
        (each) => each.leads && each.series === task.series
      );
      if (
        task.series !== null &&
        known &&
        model.patterns[task.series] === pattern
      ) {
        return "ok";
      }
      if (!task.start) {
        return "BAD_REQUEST";
      }
      const later = fromHereOn(model, task).filter((each) => each !== task);
      const kept = later.filter((each) => each.ownEdit);
      model.tasks = model.tasks.filter(
        (each) => !later.includes(each) || kept.includes(each)
      );
      if (task.series === null) {
        task.ownEdit = false;
      }
      // From its first day it is the same series; from a later one, a new one.
      if (task.leads && task.series !== null) {
        model.patterns[task.series] = pattern;
      } else {
        task.series = model.patterns.push(pattern) - 1;
        task.leads = true;
      }
      for (const each of kept) {
        each.series = task.series;
        each.leads = false;
      }
      addDays(
        model,
        task,
        patternDays(task.start, action.pattern).filter(
          (date) =>
            date !== task.start && !kept.some((each) => each.start === date)
        )
      );
      return "ok";
    }
    case "delete": {
      if (action.scope === "following" && task.series !== null && !task.start) {
        // Real bug 2: this day stays, though the answer is "ok".
        return "ok";
      }
      const gone =
        action.scope === "following" ? fromHereOn(model, task) : [task];
      model.tasks = model.tasks.filter((each) => !gone.includes(each));
      return "ok";
    }
    case "addBlock":
      if (task.series !== null) {
        return "BAD_REQUEST";
      }
      // The time it already had becomes its first block.
      if (task.blocks.length === 0 && task.start && task.time) {
        const { minutes, start, time } = task;
        task.blocks.push({ done: false, id: null, minutes, start, time });
      }
      task.blocks.push({
        done: false,
        id: null,
        minutes: 45,
        start: action.start,
        time: action.time,
      });
      break;
    case "finishBlock":
      if (block) {
        block.done = action.done;
      }
      break;
    case "moveBlock":
      if (block) {
        block.start = action.start;
      }
      break;
    case "deleteBlock":
      task.blocks = task.blocks.filter((each) => each !== block);
      break;
    default:
      throw new Error("Unknown action");
  }
  showBlocks(task);
  return "ok";
}

// --------------------------------------------------------------- the real API

type Api = AppRouterClient;
type Task = Awaited<ReturnType<Api["tasks"]["get"]>>;

const { startDate, startTime } = taskSchema.shape;
const day = (text: string | null) => startDate.parse(text);
const time = (text: string | null) => startTime.parse(text);

function call(api: Api, action: Action, { blockId, taskId }: Target) {
  const { tasks } = api;
  const update = (
    task: Parameters<Api["tasks"]["update"]>[0]["task"],
    scope: Scope = "this"
  ) => tasks.update({ id: taskId, scope, task });
  const daily = (pattern: Pattern) => ({ ...pattern, freq: "DAILY" as const });
  const on = (text: string) => startDate.unwrap().parse(text);

  switch (action.op) {
    case "create":
      return tasks.create({
        dueDate: day(action.due),
        recurrence: action.repeat && daily(action.repeat),
        startDate: day(action.start),
        startTime: time(action.time),
        title: action.title,
      });
    case "edit": {
      const { change, scope } = action;
      if ("title" in change) {
        return update({ title: change.title }, scope);
      }
      return "start" in change
        ? update({ startDate: on(change.start) }, scope)
        : update({ startTime: time(change.time) }, scope);
    }
    case "setDue":
      return update({ dueDate: day(action.due) });
    case "clearStart":
      return update({ startDate: null });
    case "complete":
      return update({ status: action.done ? "done" : "todo" }, action.scope);
    case "repeat":
      return update({ recurrence: daily(action.pattern) }, "following");
    case "delete":
      return tasks.delete({ id: taskId, scope: action.scope });
    case "addBlock":
      return tasks.addBlock({
        block: {
          durationMinutes: 45,
          startDate: on(action.start),
          startTime: startTime.unwrap().parse(action.time),
        },
        taskId,
      });
    case "finishBlock":
      return tasks.updateBlock({
        block: { done: action.done },
        blockId,
        taskId,
      });
    case "moveBlock":
      return tasks.updateBlock({
        block: { startDate: on(action.start) },
        blockId,
        taskId,
      });
    case "deleteBlock":
      return tasks.deleteBlock({ blockId, taskId });
    case "list":
      return tasks.list({
        params: {
          query: action.query,
          startDateMax: day(action.to),
          startDateMin: day(action.from),
          status: action.done === null ? null : [action.done ? "done" : "todo"],
        },
      });
    default:
      throw new Error("Unknown action");
  }
}

const show = (value: unknown) => (value === null ? "-" : String(value));

/** One task as a line, from either side. */
const line = (task: Omit<ModelTask, "id" | "leads" | "ownEdit">) =>
  [
    task.title,
    `${show(task.start)} ${show(task.time)} ${task.minutes}m`,
    `due ${show(task.due)}`,
    task.doneAt === null ? "open" : `done ${task.doneAt}`,
    ...(task.series === null ? [] : ["repeats"]),
    ...task.blocks.map(
      (block) =>
        `[${block.start} ${block.time} ${block.minutes}m${block.done ? " done" : ""}]`
    ),
  ].join(", ");

export interface SeenTask extends Omit<ModelTask, "id" | "leads" | "ownEdit"> {
  id: string;
  seriesId: string | null;
}

const seen = (task: Task): SeenTask => ({
  blocks: task.blocks
    .map((block) => ({
      done: block.done,
      id: block.id,
      minutes: block.durationMinutes,
      start: String(block.startDate),
      time: String(block.startTime),
    }))
    // Two at the same time come in the order of their random IDs.
    .sort((a, b) =>
      a.start === b.start && a.time === b.time
        ? Number(a.done) - Number(b.done)
        : 0
    ),
  // A task has a completion time exactly while it is done.
  doneAt:
    (task.status === "done") === (task.completedAt !== null)
      ? task.completedAt && String(task.completedAt)
      : `${task.status} with completedAt ${show(task.completedAt)}`,
  due: task.dueDate && String(task.dueDate),
  id: task.id,
  minutes: task.durationMinutes,
  series: task.seriesMasterId === null ? null : 0,
  seriesId: task.seriesMasterId,
  start: task.startDate && String(task.startDate),
  time: task.startTime && String(task.startTime),
  title: task.title,
});

export const readTasks = async (api: Api) => (await api.tasks.list()).map(seen);

export interface Answer {
  outcome: string;
  /** The tasks in the answer. */
  tasks: SeenTask[];
}

export async function send(
  api: Api,
  action: Action,
  target: Target
): Promise<Answer> {
  try {
    const result = await call(api, action, target);
    return { outcome: "ok", tasks: [result ?? []].flat().map(seen) };
  } catch (error) {
    if (error instanceof ORPCError) {
      return {
        outcome:
          error.code === "NOT_FOUND" || error.code === "BAD_REQUEST"
            ? error.code
            : `failed with ${error.code}`,
        tasks: [],
      };
    }
    throw error;
  }
}

// ------------------------------------------------------------- comparing them

export interface Call {
  action: Action;
  answer: Answer;
  target: Target;
}

/** The model with the server's new IDs and completion times filled in. */
function compareTasks(model: Model, server: SeenTask[]) {
  const learned = structuredClone(model);
  const rest = new Map(server.map((task) => [task.id, task]));
  const expected: string[] = [];
  const actual: string[] = [];
  // The ones with an ID first, so a new one can't be taken for one of them.
  const inOrder = learned.tasks.toSorted(
    (a, b) => Number(a.id === null) - Number(b.id === null)
  );
  /** The server's ID for a series, by the model's number. */
  const seriesIds = new Map<number, string | null>();
  for (const task of inOrder) {
    const alike = [...rest.values()].filter(
      (other) => line(other) === line(task)
    );
    const seriesId = task.series === null ? null : seriesIds.get(task.series);
    const twin =
      task.id === null
        ? // Two series can have the same day; take the one of its own series.
          (alike.find((other) => other.seriesId === seriesId) ?? alike[0])
        : rest.get(task.id);
    if (twin) {
      rest.delete(twin.id);
      task.id = twin.id;
      if (task.series !== null) {
        seriesIds.set(task.series, twin.seriesId);
      }
      if (task.doneAt === "now" && twin.doneAt !== null) {
        task.doneAt = twin.doneAt;
      }
      for (const block of task.blocks) {
        block.id ??=
          twin.blocks.find(
            ({ id }) => !task.blocks.some((known) => known.id === id)
          )?.id ?? null;
      }
    }
    expected.push(line(task));
    actual.push(twin ? line(twin) : "(missing)");
  }
  for (const extra of rest.values()) {
    expected.push("(nothing)");
    actual.push(line(extra));
  }
  return { actual, expected, learned };
}

/** The lines a list call should give, whatever their order. */
const listed = (model: Model, action: Action & { op: "list" }) =>
  model.tasks
    .filter(
      (task) =>
        (action.done === null || action.done === (task.doneAt !== null)) &&
        (action.from === null ||
          (task.start !== null && task.start >= action.from)) &&
        (action.to === null ||
          (task.start !== null && task.start <= action.to)) &&
        (action.query === null || task.title.includes(action.query))
    )
    .map(title)
    .sort();

const title = (task: Pick<ModelTask, "title" | "start">) =>
  `${task.title} ${show(task.start)}`;

/** What one order of the calls should have led to, against what it did. */
function judgeOrder(model: Model, calls: Call[], server: SeenTask[]) {
  const after = structuredClone(model);
  const expected: string[] = [];
  const actual: string[] = [];
  for (const { action, answer, target } of calls) {
    expected.push(`${action.op}: ${apply(after, action, target)}`);
    actual.push(`${action.op}: ${answer.outcome}`);
    if (action.op === "list") {
      expected.push(...listed(after, action));
      actual.push(...answer.tasks.map(title).sort());
    } else if (calls.length === 1) {
      // The tasks it answers with are the tasks as saved.
      const ids = new Set(answer.tasks.map(({ id }) => id));
      expected.push(
        ...server
          .filter(({ id }) => ids.has(id))
          .map(line)
          .sort()
      );
      actual.push(...answer.tasks.map(line).sort());
    }
  }
  const tasks = compareTasks(after, server);
  return {
    actual: [...actual, ...tasks.actual],
    expected: [...expected, ...tasks.expected],
    learned: tasks.learned,
  };
}

/**
 * Whether what the server answered and now holds is what the calls should give
 * in some order. `expected` and `actual` are equal lines if so, and `learned`
 * is the model afterwards.
 */
export function judge(model: Model, calls: Call[], server: SeenTask[]) {
  const orders = calls.length === 2 ? [calls, calls.toReversed()] : [calls];
  const results = orders.map((order) => judgeOrder(model, order, server));
  const fits = results.find(
    ({ actual, expected }) => actual.join("\n") === expected.join("\n")
  );
  const [first] = results;
  if (!first) {
    throw new Error("Nothing was called");
  }
  return fits ?? first;
}

/** The lines that differ, for a report. */
export const difference = (actual: string[], expected: string[]) =>
  expected
    .flatMap((wanted, index) =>
      wanted === actual[index]
        ? []
        : [`expected ${wanted}`, `     got ${actual[index]}`]
    )
    .join("\n");
