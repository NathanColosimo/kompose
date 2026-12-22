import { afterAll, afterEach, beforeEach, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  useTaskMutations,
  useTasksQuery,
} from "@kompose/state/hooks/use-tasks";
import { StateProvider } from "@kompose/state/state-provider";
import type { TaskUpdateVariables } from "@kompose/state/subtasks";
import type { TaskFormValues } from "@kompose/state/task-reading";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo } from "react";
import type { UseFormReturn } from "react-hook-form";
import { useForm } from "react-hook-form";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { useSyncedFields } from "./use-synced-fields";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const day = (date: string) => Temporal.PlainDate.from(date);
const valuesOf = (task?: Task): TaskFormValues => ({
  description: task?.description ?? "",
  dueDate: null,
  durationMinutes: 30,
  links: [],
  recurrence: null,
  startDate: task?.startDate ?? null,
  startTime: null,
  tagIds: [],
  title: task?.title ?? "",
});

let client: QueryClient;
let form: UseFormReturn<TaskFormValues>;
let updateTask: ReturnType<typeof useTaskMutations>["updateTask"];
function Editor() {
  ({ updateTask } = useTaskMutations());
  const task = useTasksQuery().data?.[0];
  const saved = useMemo(() => valuesOf(task), [task]);
  form = useForm<TaskFormValues>({ defaultValues: saved });
  useSyncedFields(saved, form);
  return null;
}

let onServer: Partial<Task>;
/** Has the server do and answer the next save. */
let land: (() => void)[];
let renderer: ReactTestRenderer;
beforeEach(async () => {
  onServer = {
    description: "- [ ] Milk\n- [ ] Eggs",
    id: "groceries",
    startDate: day("2026-11-06"),
    title: "Groceries",
  };
  land = [];
  client = new QueryClient();
  const orpc = createORPCClient<AppRouterClient>({
    call: (path, input) => {
      const { promise, resolve } = Promise.withResolvers<unknown>();
      const answer = () => resolve([{ ...onServer }]);
      if (path[1] === "update") {
        land.push(() => {
          Object.assign(onServer, (input as TaskUpdateVariables).task);
          answer();
        });
      } else {
        answer();
      }
      return promise;
    },
  });
  await act(() => {
    renderer = create(
      <QueryClientProvider client={client}>
        <StateProvider
          config={{ orpc }}
          storage={{ getItem: () => null, setItem: () => undefined }}
        >
          <Editor />
        </StateProvider>
      </QueryClientProvider>
    );
  });
  await act(() => sleep(1));
});
afterEach(async () => {
  await act(() => renderer.unmount());
});

/** Reads the list, as the app does when it hears that a task changed. */
const refetch = () =>
  act(async () => {
    await client.refetchQueries();
    await sleep(1);
  });

test("an edit stays when the task changes elsewhere, until it's set back", async () => {
  form.setValue("startDate", day("2026-11-09"));
  form.setValue("title", "Groceries!");
  form.setValue("title", "Groceries");
  Object.assign(onServer, { startDate: day("2026-11-07"), title: "Food" });
  await refetch();
  expect(form.getValues("startDate")?.toString()).toBe("2026-11-09");
  expect(form.getValues("title")).toBe("Food");
});

test("a list fetched between two ticks doesn't undo the second", async () => {
  const tick = (description: string) =>
    act(async () => {
      updateTask.mutate({
        id: "groceries",
        scope: "this",
        task: { description },
      });
      form.setValue("description", description);
      await sleep(1);
    });
  await tick("- [x] Milk\n- [ ] Eggs");
  await tick("- [x] Milk\n- [x] Eggs");
  land.shift()?.();
  await refetch();
  expect(form.getValues("description")).toBe("- [x] Milk\n- [x] Eggs");
});
