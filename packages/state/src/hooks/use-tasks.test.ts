import { expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { Temporal } from "temporal-polyfill";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import type { StateConfig } from "../config";
import { taskBlockMutationOptions, taskBlockWrites } from "./use-tasks";

const BLOCK = "01a26291-694b-7aa8-8aca-dbff165d93f0";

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
  id: "task",
  startDate: Temporal.PlainDate.from("2026-12-13"),
  startTime: Temporal.PlainTime.from("09:00"),
} as TaskSelectDecoded;

const workedMinutes = (tasks: unknown) =>
  (tasks as TaskSelectDecoded[])[0]?.blocks.map((b) => b.workedMinutes);

test("confirming a block shows at once, is sent encoded, and comes back on failure", async () => {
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
    taskBlockMutationOptions(
      queryClient,
      { notifyError: (error) => told.push(error) },
      taskBlockWrites(orpc).updateBlock
    )
  );

  await observer
    .mutate({ block: { workedMinutes: 120 }, blockId: BLOCK })
    .catch(() => undefined);

  expect(sent).toEqual([{ block: { workedMinutes: 120 }, blockId: BLOCK }]);
  expect(workedMinutes(whileSent[0])).toEqual([120, null]);
  expect(workedMinutes(queryClient.getQueryData(TASKS_QUERY_KEY))).toEqual([
    null,
    null,
  ]);
  expect(told.map((error) => error.message)).toEqual(["failed"]);
});
