import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { Task } from "@kompose/api/routers/task/contract";
import {
  listedTagsAtom,
  listedTasksAtom,
  taskAtomFamily,
} from "@kompose/state/atoms/kept-rows";
import { tagsQueryAtom } from "@kompose/state/atoms/tags";
import { tasksQueryAtom } from "@kompose/state/atoms/tasks";
import { useTags } from "@kompose/state/hooks/use-tags";
import { StateProvider } from "@kompose/state/state-provider";
import type { TaskUpdateVariables } from "@kompose/state/subtasks";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToString } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import {
  keepRowsAtom,
  restartWaitAtom,
  useToggleDone,
} from "./use-toggle-done";

// No page here, so nothing fades or slides.
let isEditorOpen = false;
beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(globalThis, {
    document: {
      querySelector: () => (isEditorOpen ? {} : null),
      querySelectorAll: () => [],
    },
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame: () => undefined,
  });
});
afterEach(() => {
  jest.useRealTimers();
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(globalThis, "matchMedia");
  Reflect.deleteProperty(globalThis, "requestAnimationFrame");
});

const beforeTheTick = Temporal.Instant.from("2026-01-05T09:00:00Z");
let toggleDone: ReturnType<typeof useToggleDone>;
let deleteTag: ReturnType<typeof useTags>["deleteTag"];
function Row() {
  toggleDone = useToggleDone();
  ({ deleteTag } = useTags());
  return null;
}

/** A list of milk, mom and mom's subtask, on a server that saves the ticks. */
async function openList() {
  const statuses = new Map<string, Task["status"]>([
    ["milk", "todo"],
    ["mom", "todo"],
    ["mom's card", "todo"],
  ]);
  const saved: TaskUpdateVariables["task"][] = [];
  const orpc = createORPCClient<AppRouterClient>({
    call: (path, input) => {
      if (path[0] === "tags") {
        return Promise.resolve(
          path[1] === "list" ? [{ id: "home", name: "Home" }] : null
        );
      }
      if (path.at(-1) === "update") {
        const { id, task } = input as TaskUpdateVariables;
        saved.push(task);
        statuses.set(id, task.status ?? "todo");
      }
      return Promise.resolve(
        [...statuses].map(([id, status]) => ({
          id,
          parentTaskId: id === "mom's card" ? "mom" : null,
          status,
          updatedAt: beforeTheTick,
        }))
      );
    },
  });

  const store = createStore();
  renderToString(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <StateProvider
          config={{ orpc }}
          storage={{ getItem: () => null, setItem: () => undefined }}
        >
          <Row />
        </StateProvider>
      </QueryClientProvider>
    </Provider>
  );
  store.sub(listedTasksAtom, () => undefined);
  const wait = async (ms: number) => {
    jest.advanceTimersByTime(ms);
    await store.get(tasksQueryAtom).refetch();
    jest.advanceTimersByTime(0);
  };
  await wait(0);
  const now = (id: string) => store.get(taskAtomFamily(id))?.status ?? "todo";
  return {
    listed: () => store.get(listedTasksAtom).map(({ status }) => status),
    now,
    press: async (id: string) => {
      toggleDone({ id, status: now(id) });
      await wait(0);
    },
    saved,
    statuses,
    store,
    wait,
  };
}

test("ticked rows stay until the list is left alone, then leave together", async () => {
  const { listed, now, press, statuses, store, wait } = await openList();
  await press("milk");
  await wait(900);
  // "Finish all" on a task with a subtask.
  store.set(keepRowsAtom, "mom");
  statuses.set("mom", "done").set("mom's card", "done");
  await wait(900);
  store.set(restartWaitAtom);
  await wait(500);
  expect(now("mom's card")).toBe("done");
  expect(listed()).toEqual(["todo", "todo", "todo"]);

  isEditorOpen = true;
  await wait(100);
  isEditorOpen = false;
  await wait(900);
  expect(listed()).toEqual(["todo", "todo", "todo"]);

  await wait(200);
  await wait(40);
  expect(listed()).toEqual(["done", "done", "done"]);
});

test("a tick taken back gives the task its old time, so it keeps its place", async () => {
  const { press, saved } = await openList();
  await press("milk");
  await press("milk");
  expect(saved.map((task) => ({ ...task }))).toEqual([
    { status: "done" },
    { status: "todo", updatedAt: beforeTheTick },
  ]);
});

test("a tag deleted here goes at once, even right after a tick", async () => {
  const { press, store } = await openList();
  store.sub(listedTagsAtom, () => undefined);
  await store.get(tagsQueryAtom).refetch();
  jest.advanceTimersByTime(0);
  await press("milk");
  expect(store.get(listedTagsAtom)).toHaveLength(1);
  // The tags' own popover is open now, and would hold the rows.
  isEditorOpen = true;
  await deleteTag.mutateAsync("home");
  isEditorOpen = false;
  jest.advanceTimersByTime(0);
  expect(store.get(listedTagsAtom)).toHaveLength(0);
});
