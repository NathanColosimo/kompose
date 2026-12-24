import type { Mock } from "bun:test";
import { afterAll, afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { useTags } from "./use-tags";
import { useTaskMutations } from "./use-tasks";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const home: TagSelect = {
  color: null,
  createdAt: Temporal.Instant.from("2026-01-01T00:00:00Z"),
  icon: "Tag",
  id: uuidv7(),
  name: "Home",
  updatedAt: Temporal.Instant.from("2026-01-01T00:00:00Z"),
  userId: "test",
};
const work = { ...home, id: uuidv7(), name: "Work" };

let renderer: ReactTestRenderer | undefined;
let tags: ReturnType<typeof useTags>;
let tasks: ReturnType<typeof useTaskMutations>;

function Harness() {
  tags = useTags();
  tasks = useTaskMutations();
  return null;
}

async function render(
  client: QueryClient,
  call: Mock<(path: string[]) => Promise<unknown>>
) {
  const store = createStore();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({ call }),
  });
  await act(() => {
    renderer = create(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Harness />
        </QueryClientProvider>
      </Provider>
    );
  });
}

afterEach(async () => {
  await act(() => renderer?.unmount());
});

test.each(["update", "delete"])(
  "a failed %s keeps another tag's saved rename in order",
  async (operation) => {
    const pending = Promise.withResolvers<never>();
    const renamed = { ...home, name: "Yard" };
    const call = mock()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(renamed);
    const client = new QueryClient();
    client.setQueryData(TAGS_QUERY_KEY, [home, work]);
    await render(client, call);
    const cached = () => client.getQueryData(TAGS_QUERY_KEY);

    await act(async () => {
      const first =
        operation === "update"
          ? tags.updateTag.mutateAsync({ id: work.id, color: "rose" })
          : tags.deleteTag.mutateAsync(work.id);
      const second = tags.updateTag.mutateAsync({
        id: home.id,
        name: renamed.name,
      });
      await new Promise((resolve) => setTimeout(resolve));
      expect(cached()).toEqual(
        operation === "update"
          ? [{ ...work, color: "rose" }, renamed]
          : [renamed]
      );
      // Sent one after the other: the server could turn two around.
      expect(call).toHaveBeenCalledTimes(1);
      pending.reject(new Error("failed"));
      await expect(first).rejects.toThrow("failed");
      await second;
    });
    expect(cached()).toEqual([work, renamed]);
  }
);

// The server leaves a tag it doesn't have off the task, without an error.
test.each(["create", "update"])(
  "a task %s waits for the tag being made for it",
  async (operation) => {
    const made = Promise.withResolvers<TagSelect>();
    const call = mock().mockReturnValueOnce(made.promise).mockResolvedValue([]);
    const client = new QueryClient();
    client.setQueryData(TAGS_QUERY_KEY, [work]);
    client.setQueryData(TASKS_QUERY_KEY, []);
    await render(client, call);

    await act(async () => {
      tags.createTag.mutate({ icon: "Tag", id: home.id, name: home.name });
      const saved =
        operation === "create"
          ? tasks.createTask.mutateAsync({
              id: uuidv7(),
              tagIds: [home.id],
              title: "Sweep",
            })
          : tasks.updateTask.mutateAsync({
              id: uuidv7(),
              scope: "this",
              task: { tagIds: [home.id] },
            });
      await new Promise((resolve) => setTimeout(resolve));
      expect(client.getQueryData(TAGS_QUERY_KEY)).toMatchObject([
        { name: "Home" },
        { name: "Work" },
      ]);
      expect(call.mock.calls.map(([path]) => path)).toEqual([
        ["tags", "create"],
      ]);
      made.resolve(home);
      await saved;
    });
    expect(call.mock.calls[1]?.[0]).toEqual(["tasks", operation]);
  }
);

test("a tick doesn't wait for another task's tag, and a failed tag doesn't hold its own", async () => {
  const made = Promise.withResolvers<never>();
  const call = mock((path: string[]) =>
    path.join(".") === "tags.create" ? made.promise : Promise.resolve([work])
  );
  const client = new QueryClient();
  client.setQueryData(TAGS_QUERY_KEY, [work]);
  await render(client, call);

  await act(async () => {
    tags.createTag.mutate({ icon: "Tag", id: home.id, name: home.name });
    await tasks.updateTask.mutateAsync({
      id: uuidv7(),
      scope: "this",
      task: { status: "done" },
    });
    const saved = tasks.updateTask.mutateAsync({
      id: uuidv7(),
      scope: "this",
      task: { tagIds: [home.id] },
    });
    made.reject(new Error("failed"));
    await saved;
  });
  expect(client.getQueryData(TAGS_QUERY_KEY)).toEqual([work]);
});

test("a tag made during the first load doesn't stand in for the list", async () => {
  const list = Promise.withResolvers<TagSelect[]>();
  const call = mock()
    .mockReturnValueOnce(new Promise(() => undefined))
    .mockResolvedValueOnce(home)
    .mockReturnValueOnce(list.promise);
  const client = new QueryClient();
  await render(client, call);

  await act(async () => {
    await tags.createTag.mutateAsync({
      icon: "Tag",
      id: home.id,
      name: home.name,
    });
    expect(client.getQueryData(TAGS_QUERY_KEY)).toBeUndefined();
    list.resolve([home, work]);
  });
  expect(client.getQueryData(TAGS_QUERY_KEY)).toEqual([home, work]);
});

test.each(["update", "delete"])(
  "a tag %s made while the tag is being made is sent after it, and stays",
  async (operation) => {
    const made = Promise.withResolvers<TagSelect>();
    const changed = Promise.withResolvers<unknown>();
    const call = mock()
      .mockReturnValueOnce(made.promise)
      .mockReturnValueOnce(changed.promise)
      .mockResolvedValue([work]);
    const client = new QueryClient();
    client.setQueryData(TAGS_QUERY_KEY, [work]);
    await render(client, call);
    const calls = () => call.mock.calls.map(([path]) => path.join("."));
    const rose = { ...home, color: "rose" };
    const shown = () =>
      expect(client.getQueryData(TAGS_QUERY_KEY)).toMatchObject(
        operation === "update"
          ? [{ color: "rose", name: "Home" }, { name: "Work" }]
          : [{ name: "Work" }]
      );

    await act(async () => {
      tags.createTag.mutate({ icon: "Tag", id: home.id, name: home.name });
      await new Promise((resolve) => setTimeout(resolve));
      const saved =
        operation === "update"
          ? tags.updateTag.mutateAsync({ color: "rose", id: home.id })
          : tags.deleteTag.mutateAsync(home.id);
      await new Promise((resolve) => setTimeout(resolve));
      shown();
      expect(calls()).toEqual(["tags.create"]);
      made.resolve(home);
      await new Promise((resolve) => setTimeout(resolve));
      shown();
      expect(calls()).toEqual(["tags.create", `tags.${operation}`]);
      changed.resolve(operation === "update" ? rose : null);
      await saved;
    });
    expect(calls()).toEqual(["tags.create", `tags.${operation}`, "tags.list"]);
  }
);

test("a tag that fails leaves the one still being made with it", async () => {
  const fails = Promise.withResolvers<never>();
  const made = Promise.withResolvers<TagSelect>();
  const call = mock()
    .mockReturnValueOnce(fails.promise)
    .mockReturnValueOnce(made.promise)
    .mockResolvedValue([work]);
  const client = new QueryClient();
  client.setQueryData(TAGS_QUERY_KEY, []);
  await render(client, call);
  const calls = () => call.mock.calls.map(([path]) => path.join("."));

  await act(async () => {
    const failed = tags.createTag.mutateAsync({ ...home, color: undefined });
    const saved = tags.createTag.mutateAsync({ ...work, color: undefined });
    await new Promise((resolve) => setTimeout(resolve));
    fails.reject(new Error("failed"));
    await expect(failed).rejects.toThrow("failed");
    await new Promise((resolve) => setTimeout(resolve));
    expect(client.getQueryData(TAGS_QUERY_KEY)).toMatchObject([
      { name: "Work" },
    ]);
    // The server's list doesn't have it yet.
    expect(calls()).toEqual(["tags.create", "tags.create"]);
    made.resolve(work);
    await saved;
  });
  expect(calls()).toEqual(["tags.create", "tags.create", "tags.list"]);
});
