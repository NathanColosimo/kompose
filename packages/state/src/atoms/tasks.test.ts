import { expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { createORPCClient } from "@orpc/client";
import { Temporal } from "temporal-polyfill";
import { tasksQueryOptions } from "./tasks";

const PLAN = "01a26291-694b-7aa8-8aca-dbff165d93f0";
const GROCERIES = "01a26291-694b-7aa8-8aca-dbff165d93f1";

const sentTask = (id: string, title: string) => ({
  completedAt: null,
  createdAt: Temporal.Instant.from("2026-12-01T09:00:00Z"),
  description: null,
  dueDate: null,
  durationMinutes: 30,
  id,
  isException: false,
  links: [],
  recurrence: null,
  seriesMasterId: null,
  startDate: Temporal.PlainDate.from("2026-12-04"),
  startTime: Temporal.PlainTime.from("12:30"),
  status: "todo",
  tags: [],
  title,
  updatedAt: Temporal.Instant.from("2026-12-01T09:00:00Z"),
  userId: "user",
});

test("a refetch keeps the tasks it leaves unchanged", async () => {
  let sent = [
    sentTask(PLAN, "Plan the trip"),
    sentTask(GROCERIES, "Groceries"),
  ];
  const { queryFn } = tasksQueryOptions(
    createORPCClient<AppRouterClient>({ call: () => Promise.resolve(sent) })
  );
  const [planned, groceries] = await queryFn();

  sent = [
    sentTask(PLAN, "Plan the trip"),
    sentTask(GROCERIES, "Groceries, again"),
  ];
  const [plannedAgain, groceriesAgain] = await queryFn();

  // The same object: a new one draws its row and blocks again.
  expect(plannedAgain).toBe(planned);
  expect(groceriesAgain).not.toBe(groceries);
  expect(groceriesAgain?.title).toBe("Groceries, again");
});
