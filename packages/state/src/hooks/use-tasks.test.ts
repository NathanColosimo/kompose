import { expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { Temporal } from "temporal-polyfill";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import type { StateConfig } from "../config";
import { taskBlockMutations } from "./use-tasks";

const BLOCK = "01a26291-694b-7aa8-8aca-dbff165d93f0";
const TASK = "01a26291-694b-7aa8-8aca-dbff165d93e0";

const task = {
  blocks: [
    {
      durationMinutes: 120,
      id: BLOCK,
      startDate: Temporal.PlainDate.from("2026-12-13"),
      startTime: Temporal.PlainTime.from("09:00"),
      workedMinutes: null,
    },
    {
      durationMinutes: 120,
      id: "01a26291-694b-7aa8-8aca-dbff165d93f1",
      startDate: Temporal.PlainDate.from("2026-12-14"),
      startTime: Temporal.PlainTime.from("09:00"),
      workedMinutes: null,
    },
  ],
  id: TASK,
  startDate: Temporal.PlainDate.from("2026-12-13"),
  startTime: Temporal.PlainTime.from("09:00"),
} as TaskSelectDecoded;

const workedMinutes = (tasks: unknown) =>
  (tasks as TaskSelectDecoded[])[0]?.blocks.map((b) => b.workedMinutes);
const startDate = (tasks: unknown) =>
  (tasks as TaskSelectDecoded[])[0]?.startDate?.toString();

test("confirming a block shows at once, with the task on its next block, is sent encoded, and comes back on failure", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(TASKS_QUERY_KEY, [task]);
  const sent: unknown[] = [];
  const whileSent: unknown[] = [];
  const told: Error[] = [];
  const orpc = {
    tasks: {
      updateBlock: (input: unknown) => {
        sent.push(input);
        whileSent.push(queryClient.getQueryData(TASKS_QUERY_KEY));
        return Promise.reject(new Error("failed"));
      },
    },
  } as unknown as StateConfig["orpc"];
  const observer = new MutationObserver(
    queryClient,
    taskBlockMutations(queryClient, {
      notifyError: (error: Error) => told.push(error),
      orpc,
    }).updateBlock
  );

  await observer
    .mutate({ block: { workedMinutes: 120 }, blockId: BLOCK })
    .catch(() => undefined);

  expect(sent).toEqual([{ block: { workedMinutes: 120 }, blockId: BLOCK }]);
  expect(workedMinutes(whileSent[0])).toEqual([120, null]);
  expect(startDate(whileSent[0])).toBe("2026-12-14");
  expect(workedMinutes(queryClient.getQueryData(TASKS_QUERY_KEY))).toEqual([
    null,
    null,
  ]);
  expect(startDate(queryClient.getQueryData(TASKS_QUERY_KEY))).toBe(
    "2026-12-13"
  );
  expect(told.map((error) => error.message)).toEqual(["failed"]);
});

/** The task as the server sends it, with each block's worked minutes. */
const answered = (worked: (number | null)[]) => ({
  ...task,
  blocks: task.blocks.map((block, index) => ({
    ...block,
    startDate: block.startDate.toString(),
    startTime: block.startTime.toString(),
    workedMinutes: worked[index],
  })),
  completedAt: null,
  createdAt: "2026-12-01 09:00:00.000",
  description: null,
  dueDate: null,
  durationMinutes: 120,
  isException: false,
  links: [],
  recurrence: null,
  seriesMasterId: null,
  startDate: "2026-12-14",
  startTime: "09:00:00",
  status: "todo",
  tags: [],
  title: "Report",
  updatedAt: "2026-12-13 12:00:00.000",
  userId: "user",
});

test("add time shows the task the server returns, not a guess made before it answers", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(TASKS_QUERY_KEY, [task]);
  const whileSent: unknown[] = [];
  const orpc = {
    tasks: {
      addBlock: () => {
        whileSent.push(queryClient.getQueryData(TASKS_QUERY_KEY));
        return Promise.resolve(answered([120, null]));
      },
    },
  } as unknown as StateConfig["orpc"];
  const observer = new MutationObserver(
    queryClient,
    taskBlockMutations(queryClient, { orpc }).addBlock
  );

  await observer.mutate({
    block: {
      durationMinutes: 60,
      startDate: Temporal.PlainDate.from("2026-12-15"),
      startTime: Temporal.PlainTime.from("09:00"),
    },
    confirmBlock: { blockId: BLOCK, workedMinutes: 120 },
    taskId: TASK,
  });

  expect(workedMinutes(whileSent[0])).toEqual([null, null]);
  expect(workedMinutes(queryClient.getQueryData(TASKS_QUERY_KEY))).toEqual([
    120,
    null,
  ]);
});

test("confirming two blocks quickly keeps both shown while the second is sent", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(TASKS_QUERY_KEY, [task]);
  const [second] = task.blocks.slice(1);
  const { promise: secondHeld, resolve: answerSecond } =
    Promise.withResolvers<void>();
  const orpc = {
    tasks: {
      updateBlock: (input: { blockId: string }) =>
        input.blockId === BLOCK
          ? Promise.resolve(answered([120, null]))
          : secondHeld.then(() => answered([120, 120])),
    },
  } as unknown as StateConfig["orpc"];
  const options = taskBlockMutations(queryClient, { orpc }).updateBlock;
  const first = new MutationObserver(queryClient, options).mutate({
    block: { workedMinutes: 120 },
    blockId: BLOCK,
  });
  const later = new MutationObserver(queryClient, options).mutate({
    block: { workedMinutes: 120 },
    blockId: second?.id ?? "",
  });

  await first;
  expect(workedMinutes(queryClient.getQueryData(TASKS_QUERY_KEY))).toEqual([
    120, 120,
  ]);
  answerSecond();
  await later;
  expect(workedMinutes(queryClient.getQueryData(TASKS_QUERY_KEY))).toEqual([
    120, 120,
  ]);
});

test("two failed confirmations both go back, and a moved block keeps its start order while sent", async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(TASKS_QUERY_KEY, [task]);
  const [second] = task.blocks.slice(1);
  const whileSent: unknown[] = [];
  const orpc = {
    tasks: {
      updateBlock: () => {
        whileSent.push(queryClient.getQueryData(TASKS_QUERY_KEY));
        return Promise.reject(new Error("failed"));
      },
    },
  } as unknown as StateConfig["orpc"];
  const options = taskBlockMutations(queryClient, { orpc }).updateBlock;
  const confirm = (blockId: string) =>
    new MutationObserver(queryClient, options)
      .mutate({ block: { workedMinutes: 30 }, blockId })
      .catch(() => undefined);

  await Promise.all([confirm(BLOCK), confirm(second?.id ?? "")]);
  expect(workedMinutes(queryClient.getQueryData(TASKS_QUERY_KEY))).toEqual([
    null,
    null,
  ]);
  expect(startDate(queryClient.getQueryData(TASKS_QUERY_KEY))).toBe(
    "2026-12-13"
  );

  await new MutationObserver(queryClient, options)
    .mutate({
      block: { startDate: Temporal.PlainDate.from("2026-12-15") },
      blockId: BLOCK,
    })
    .catch(() => undefined);
  const [moved] = whileSent.at(-1) as TaskSelectDecoded[];
  expect(moved?.blocks.map((block) => block.startDate.toString())).toEqual([
    "2026-12-14",
    "2026-12-15",
  ]);
  expect(startDate(whileSent.at(-1))).toBe("2026-12-14");
});
