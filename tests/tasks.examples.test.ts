import { expect, test } from "bun:test";
import { taskSchema } from "@kompose/api/routers/task/contract";
import { account } from "./support";

const day = (text: string) => taskSchema.shape.startDate.unwrap().parse(text);
const time = (text: string) => taskSchema.shape.startTime.unwrap().parse(text);
const daily = (count: number) => ({
  count,
  freq: "DAILY" as const,
  interval: 1,
});

type Api = Awaited<ReturnType<typeof account>>["api"];
type Task = Awaited<ReturnType<Api["tasks"]["get"]>>;

async function create(api: Api, input: Parameters<Api["tasks"]["create"]>[0]) {
  const [task] = await api.tasks.create(input);
  if (!task) {
    throw new Error("tasks.create returned nothing");
  }
  return task;
}

/** Every task of the account, by start date, as short lines to compare. */
async function lines(api: Api, line: (task: Task) => string) {
  const tasks = await api.tasks.list();
  return tasks
    .sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)))
    .map(line);
}

test("a new task is saved as given, with defaults for the rest", async () => {
  const { api } = await account();
  const { id } = await create(api, {
    checklist: [{ done: false, text: "Milk" }],
    dueDate: day("2027-03-05"),
    title: "Shop",
  });
  const saved = await api.tasks.get({ id });
  expect(saved).toMatchObject({
    blocks: [],
    checklist: [{ done: false, text: "Milk" }],
    completedAt: null,
    durationMinutes: 30,
    startDate: null,
    startTime: null,
    status: "todo",
    title: "Shop",
  });
  expect(String(saved.dueDate)).toBe("2027-03-05");
  expect(await api.tasks.list()).toEqual([saved]);
});

test("an update changes the fields it gives, and null clears one", async () => {
  const { api } = await account();
  const { id } = await create(api, {
    description: "Two litres",
    dueDate: day("2027-03-05"),
    startDate: day("2027-03-01"),
    title: "Milk",
  });
  await api.tasks.update({
    id,
    scope: "this",
    task: { dueDate: null, title: "Oat milk" },
  });
  const saved = await api.tasks.get({ id });
  expect(saved).toMatchObject({
    description: "Two litres",
    dueDate: null,
    title: "Oat milk",
  });
  expect(String(saved.startDate)).toBe("2027-03-01");
});

test("completing records when, and only the first time; un-completing clears it", async () => {
  const { api } = await account();
  const { id } = await create(api, { title: "Call" });
  const set = async (status: "todo" | "done") => {
    await api.tasks.update({ id, scope: "this", task: { status } });
    return await api.tasks.get({ id });
  };
  const done = await set("done");
  expect(done.status).toBe("done");
  expect(done.completedAt).not.toBeNull();
  expect(String((await set("done")).completedAt)).toBe(
    String(done.completedAt)
  );
  expect(await set("todo")).toMatchObject({
    completedAt: null,
    status: "todo",
  });
});

test("a deleted task is gone, the others stay, and deleting twice is fine", async () => {
  const { api } = await account();
  const gone = await create(api, { title: "Gone" });
  await create(api, { title: "Stays" });
  await api.tasks.delete({ id: gone.id, scope: "this" });
  await api.tasks.delete({ id: gone.id, scope: "this" });
  expect(await lines(api, (task) => task.title)).toEqual(["Stays"]);
  await expect(api.tasks.get({ id: gone.id })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

test("another account can't see, change or delete a task", async () => {
  const [{ api }, other] = await Promise.all([account(), account()]);
  const { id } = await create(api, { title: "Mine" });
  expect(await other.api.tasks.list()).toEqual([]);
  await expect(
    other.api.tasks.update({ id, scope: "this", task: { title: "Theirs" } })
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await other.api.tasks.delete({ id, scope: "this" });
  expect(await lines(api, (task) => task.title)).toEqual(["Mine"]);
});

test("the list can be narrowed by status, dates, text and number", async () => {
  const { api } = await account();
  await create(api, { startDate: day("2027-03-01"), title: "Save 50%" });
  await create(api, { startDate: day("2027-03-02"), title: "Save 500" });
  await create(api, {
    startDate: day("2027-03-03"),
    status: "done",
    title: "Rest",
  });
  const titles = async (
    params: NonNullable<Parameters<Api["tasks"]["list"]>[0]>["params"]
  ) => (await api.tasks.list({ params })).map((task) => task.title);
  expect(await titles({ status: ["done"] })).toEqual(["Rest"]);
  expect(
    await titles({
      startDateMax: day("2027-03-02"),
      startDateMin: day("2027-03-02"),
    })
  ).toEqual(["Save 500"]);
  expect(await titles({ query: "save 50%" })).toEqual(["Save 50%"]);
  expect(await titles({ limit: 2 })).toEqual(["Rest", "Save 500"]);
});

test("a repeating task is made for each day, due as long after its start", async () => {
  const { api } = await account();
  await create(api, {
    checklist: [{ done: true, text: "Mat" }],
    dueDate: day("2027-03-02"),
    recurrence: daily(3),
    startDate: day("2027-03-01"),
    title: "Yoga",
  });
  expect(
    await lines(
      api,
      (task) => `${task.startDate} ${task.dueDate} ${task.checklist[0]?.done}`
    )
  ).toEqual([
    "2027-03-01 2027-03-02 true",
    "2027-03-02 2027-03-03 false",
    "2027-03-03 2027-03-04 false",
  ]);
});

/** Yoga at 09:00 on 1, 2, 3 and 4 March. */
async function yoga(api: Api) {
  const tasks = await api.tasks.create({
    recurrence: daily(4),
    startDate: day("2027-03-01"),
    startTime: time("09:00"),
    title: "Yoga",
  });
  const on = (date: string) => {
    const task = tasks.find(({ startDate }) => String(startDate) === date);
    if (!task) {
      throw new Error(`No occurrence on ${date}`);
    }
    return task.id;
  };
  return { on };
}

test("an edit to this and later days leaves earlier ones, and completes only this one", async () => {
  const { api } = await account();
  const { on } = await yoga(api);
  await api.tasks.update({
    id: on("2027-03-03"),
    scope: "following",
    task: {
      startDate: day("2027-03-05"),
      startTime: time("10:30"),
      status: "done",
      title: "Pilates",
    },
  });
  expect(
    await lines(
      api,
      (task) =>
        `${task.startDate} ${task.startTime} ${task.title} ${task.status}`
    )
  ).toEqual([
    "2027-03-01 09:00:00 Yoga todo",
    "2027-03-02 09:00:00 Yoga todo",
    "2027-03-05 10:30:00 Pilates done",
    "2027-03-06 10:30:00 Pilates todo",
  ]);
});

test("a new pattern replaces later days but keeps one changed on its own", async () => {
  const { api } = await account();
  const { on } = await yoga(api);
  await api.tasks.update({
    id: on("2027-03-04"),
    scope: "this",
    task: { title: "Yoga with Sam" },
  });
  await api.tasks.update({
    id: on("2027-03-02"),
    scope: "following",
    task: { recurrence: { count: 3, freq: "DAILY", interval: 2 } },
  });
  expect(await lines(api, (task) => `${task.startDate} ${task.title}`)).toEqual(
    [
      "2027-03-01 Yoga",
      "2027-03-02 Yoga",
      "2027-03-04 Yoga with Sam",
      "2027-03-06 Yoga",
    ]
  );
});

test("deleting one day keeps the rest; deleting this and later keeps earlier ones", async () => {
  const { api } = await account();
  const { on } = await yoga(api);
  await api.tasks.delete({ id: on("2027-03-01"), scope: "this" });
  expect(await lines(api, (task) => String(task.startDate))).toEqual([
    "2027-03-02",
    "2027-03-03",
    "2027-03-04",
  ]);
  await api.tasks.delete({ id: on("2027-03-03"), scope: "following" });
  expect(await lines(api, (task) => String(task.startDate))).toEqual([
    "2027-03-02",
  ]);
});

const slot = (
  task: Pick<Task, "durationMinutes" | "startDate" | "startTime">
) => `${task.startDate} ${task.startTime} ${task.durationMinutes}`;

test("added time keeps the first slot, and the task shows its earliest open block", async () => {
  const { api } = await account();
  const { id } = await create(api, {
    durationMinutes: 60,
    startDate: day("2027-03-02"),
    startTime: time("09:00"),
    title: "Report",
  });
  const added = await api.tasks.addBlock({
    block: {
      durationMinutes: 45,
      startDate: day("2027-03-01"),
      startTime: time("14:00"),
    },
    taskId: id,
  });
  expect(added.blocks.map(slot)).toEqual([
    "2027-03-01 14:00:00 45",
    "2027-03-02 09:00:00 60",
  ]);
  expect(slot(await api.tasks.get({ id }))).toBe("2027-03-01 14:00:00 45");

  const [first, second] = added.blocks;
  if (!(first && second)) {
    throw new Error("Expected two blocks");
  }
  const write = { block: { done: true }, taskId: id };
  await api.tasks.updateBlock({ ...write, blockId: first.id });
  expect(slot(await api.tasks.get({ id }))).toBe("2027-03-02 09:00:00 60");
  await api.tasks.deleteBlock({ blockId: second.id, taskId: id });
  expect(slot(await api.tasks.get({ id }))).toBe("2027-03-01 14:00:00 45");
  await api.tasks.deleteBlock({ blockId: first.id, taskId: id });
  expect(await api.tasks.get({ id })).toMatchObject({ blocks: [] });
});

test("blocks are refused on a repeating task, and a start on a task with blocks", async () => {
  const { api } = await account();
  const { on } = await yoga(api);
  const block = {
    durationMinutes: 30,
    startDate: day("2027-03-02"),
    startTime: time("12:00"),
  };
  await expect(
    api.tasks.addBlock({ block, taskId: on("2027-03-01") })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });

  const { id } = await create(api, { title: "Report" });
  await api.tasks.addBlock({ block, taskId: id });
  await expect(
    api.tasks.update({
      id,
      scope: "this",
      task: { startDate: day("2027-03-09") },
    })
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect(slot(await api.tasks.get({ id }))).toBe("2027-03-02 12:00:00 30");
});
