import { expect, test } from "bun:test";
import { taskSchema } from "@kompose/api/routers/task/contract";
import { account } from "./support";

/**
 * What tasks.tear.ts and tasks.commands.test.ts found on the code as it is,
 * each as a plain example. `test.failing` passes while the bug is there.
 */

type Api = Awaited<ReturnType<typeof account>>["api"];
type Task = Awaited<ReturnType<Api["tasks"]["get"]>>;
const day = (text: string) => taskSchema.shape.startDate.unwrap().parse(text);
const time = (text: string) => taskSchema.shape.startTime.unwrap().parse(text);
const daily = (count: number) => ({
  recurrence: { count, freq: "DAILY" as const, interval: 1 },
});

/** The tasks a create call makes, first day first. */
async function create(api: Api, input: Parameters<Api["tasks"]["create"]>[0]) {
  const tasks = await api.tasks.create(input);
  tasks.sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
  return tasks.map(({ id }) => id) as [string, string, string];
}

const lines = async (api: Api, line: (task: Task) => string) =>
  (await api.tasks.list()).map(line).sort();

test.failing("a new pattern on a day without a date is refused or repeats", async () => {
  const { api } = await account();
  const [first] = await create(api, {
    ...daily(1),
    startDate: day("2027-03-01"),
    title: "A",
  });
  await api.tasks.update({
    id: first,
    scope: "this",
    task: { startDate: null },
  });
  await expect(
    api.tasks.update({ id: first, scope: "following", task: daily(3) })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

test.failing("deleting a day without a date and later ones deletes that day", async () => {
  const { api } = await account();
  const [first] = await create(api, {
    ...daily(1),
    startDate: day("2027-03-01"),
    title: "A",
  });
  await api.tasks.update({
    id: first,
    scope: "this",
    task: { startDate: null },
  });
  await api.tasks.delete({ id: first, scope: "following" });
  expect(await api.tasks.list()).toEqual([]);
});

test.failing("moving a repeating task moves later due dates, whatever this day's is", async () => {
  const { api } = await account();
  const [first] = await create(api, {
    ...daily(2),
    dueDate: day("2027-03-01"),
    startDate: day("2027-03-01"),
    title: "A",
  });
  await api.tasks.update({ id: first, scope: "this", task: { dueDate: null } });
  await api.tasks.update({
    id: first,
    scope: "following",
    task: { startDate: day("2027-03-08") },
  });
  expect(
    await lines(api, ({ dueDate, startDate }) => `${startDate} due ${dueDate}`)
  ).toEqual(["2027-03-08 due null", "2027-03-09 due 2027-03-09"]);
});

test.failing("moving a repeating task keeps a later day's own due date", async () => {
  const { api } = await account();
  const [first, second] = await create(api, {
    ...daily(2),
    dueDate: day("2027-03-01"),
    startDate: day("2027-03-01"),
    title: "A",
  });
  await api.tasks.update({
    id: second,
    scope: "this",
    task: { dueDate: null },
  });
  await api.tasks.update({
    id: first,
    scope: "following",
    task: { startDate: day("2027-03-08") },
  });
  expect(
    await lines(api, ({ dueDate, startDate }) => `${startDate} due ${dueDate}`)
  ).toEqual(["2027-03-08 due 2027-03-08", "2027-03-09 due null"]);
});

test.failing("the same pattern saved again adds no days once the first is deleted", async () => {
  const { api } = await account();
  const [first, second] = await create(api, {
    ...daily(3),
    startDate: day("2027-03-01"),
    title: "A",
  });
  await api.tasks.delete({ id: first, scope: "this" });
  await api.tasks.update({ id: second, scope: "following", task: daily(3) });
  expect(await lines(api, ({ startDate }) => String(startDate))).toEqual([
    "2027-03-02",
    "2027-03-03",
  ]);
});

/** A race doesn't show every time, so each is tried on new accounts. */
const TRIES = 25;
async function atOnce(name: string, attempt: (api: Api) => Promise<boolean>) {
  let wrong = 0;
  for (let index = 0; index < TRIES; index += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: one try must not slow another
    const { api } = await account();
    wrong += Number(await attempt(api));
  }
  if (process.env.SHOW) {
    console.log(`${name}: wrong ${wrong} of ${TRIES} times`);
  }
  expect(wrong).toBe(0);
}

const timed = {
  startDate: day("2027-03-01"),
  startTime: time("09:00"),
  title: "A",
};
const block = {
  durationMinutes: 45,
  startDate: day("2027-03-02"),
  startTime: time("12:00"),
};

test.failing("a new pattern sent twice at once lays the days out once", async () => {
  await atOnce("repeat twice", async (api) => {
    const [id] = await create(api, timed);
    const save = () =>
      api.tasks.update({ id, scope: "following", task: daily(3) });
    await Promise.all([save(), save()]);
    return (await api.tasks.list()).length !== 3;
  });
}, 60_000);

test.failing("time added twice at once keeps the first slot once", async () => {
  await atOnce("add time twice", async (api) => {
    const [taskId] = await create(api, timed);
    const add = () => api.tasks.addBlock({ block, taskId });
    await Promise.all([add(), add()]);
    return (await api.tasks.get({ id: taskId })).blocks.length !== 3;
  });
}, 60_000);

test.failing("time added as the task is deleted is refused, not an error", async () => {
  await atOnce("add time and delete", async (api) => {
    const [taskId] = await create(api, timed);
    const [added] = await Promise.allSettled([
      api.tasks.addBlock({ block, taskId }),
      api.tasks.delete({ id: taskId, scope: "this" }),
    ]);
    return added.status === "rejected" && added.reason.code !== "NOT_FOUND";
  });
}, 60_000);

test.failing("a repeating task never has blocks", async () => {
  await atOnce("add time and repeat", async (api) => {
    const [id] = await create(api, timed);
    await Promise.allSettled([
      api.tasks.addBlock({ block, taskId: id }),
      api.tasks.update({ id, scope: "this", task: daily(2) }),
    ]);
    const task = await api.tasks.get({ id });
    return task.blocks.length > 0 && task.seriesMasterId !== null;
  });
}, 60_000);

test.failing("only a done task has a completion time", async () => {
  await atOnce("done and not done", async (api) => {
    const [id] = await create(api, { title: "A" });
    const set = (status: "todo" | "done") =>
      api.tasks.update({ id, scope: "this", task: { status } });
    await Promise.all([set("done"), set("todo")]);
    const task = await api.tasks.get({ id });
    return (task.status === "done") !== (task.completedAt !== null);
  });
}, 60_000);
