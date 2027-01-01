import { afterEach, expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import type { TagSelect } from "@kompose/api/routers/tag/contract";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { Temporal } from "temporal-polyfill";
import { uuidv7 } from "uuidv7";
import { TAGS_QUERY_KEY } from "../atoms/tags";
import { cachedTasks, TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { setupReactAct } from "./setup-react-act";
import { useTags } from "./use-tags";
import { useTaskMutations, useTasksQuery } from "./use-tasks";

setupReactAct();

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
let taskWrites: ReturnType<typeof useTaskMutations>;

function Harness() {
  tags = useTags();
  taskWrites = useTaskMutations();
  useTasksQuery();
  return null;
}

afterEach(async () => {
  await act(() => renderer?.unmount());
});

const untagged = { id: "untagged", tags: [] };
const listOf = (tasks: unknown[]) => ({
  repeats: { rules: [], taken: [] },
  tasks,
});

async function setup(call: ReturnType<typeof mock>) {
  const client = new QueryClient();
  client.setQueryData(TAGS_QUERY_KEY, [home, work]);
  client.setQueryData(
    TASKS_QUERY_KEY,
    listOf([{ id: "tagged", tags: [home, work] }, untagged])
  );
  const store = createStore();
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
  return {
    cached: () => client.getQueryData(TAGS_QUERY_KEY),
    tasks: (): unknown[] | undefined => cachedTasks(client),
  };
}

test.each(["update", "delete"])(
  "a tag %s shows on its tasks before the server answers, and a failed one keeps another tag's rename",
  async (operation) => {
    const pending = Promise.withResolvers<never>();
    const renamed = { ...home, name: "Yard" };
    // The rename is never answered, so only the rollback can be what keeps it.
    const call = mock()
      .mockReturnValueOnce(pending.promise)
      .mockReturnValue(Promise.withResolvers<never>().promise);
    const { cached, tasks } = await setup(call);

    await act(async () => {
      const first =
        operation === "update"
          ? tags.updateTag.mutateAsync({ id: work.id, color: "rose" })
          : tags.deleteTag.mutateAsync(work.id);
      tags.updateTag.mutate({ id: home.id, name: renamed.name });
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
      const changed =
        operation === "update" ? [{ ...work, color: "rose" }] : [];
      expect(cached()).toEqual([...changed, renamed]);
      expect(tasks()).toEqual([
        { id: "tagged", tags: [...changed, renamed] },
        untagged,
      ]);
      // The rename waits its turn, and no list is read again meanwhile.
      expect(call).toHaveBeenCalledTimes(1);
      pending.reject(new Error("failed"));
      await expect(first).rejects.toThrow("failed");
    });
    expect(cached()).toEqual([work, renamed]);
    expect(tasks()).toEqual([
      { id: "tagged", tags: [work, renamed] },
      untagged,
    ]);
  }
);

test("a failed rename keeps a recolor of the same tag made after it", async () => {
  const pending = Promise.withResolvers<never>();
  const recolored = { ...work, color: "rose" };
  const call = mock()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(recolored)
    .mockReturnValue(Promise.withResolvers<never>().promise);
  const { cached, tasks } = await setup(call);

  await act(async () => {
    const rename = tags.updateTag.mutateAsync({ id: work.id, name: "Office" });
    const recolor = tags.updateTag.mutateAsync({ id: work.id, color: "rose" });
    pending.reject(new Error("failed"));
    await expect(rename).rejects.toThrow("failed");
    await recolor;
  });
  expect(cached()).toEqual([home, recolored]);
  expect(tasks()).toEqual([
    { id: "tagged", tags: [home, recolored] },
    untagged,
  ]);
});

test("a save's answer doesn't take back a later edit of the tag that is still to be sent", async () => {
  const call = mock()
    .mockResolvedValueOnce({ ...work, name: "Office" })
    .mockReturnValue(Promise.withResolvers<never>().promise);
  const { cached } = await setup(call);

  await act(async () => {
    const rename = tags.updateTag.mutateAsync({ id: work.id, name: "Office" });
    tags.updateTag.mutate({ id: work.id, color: "rose" });
    await rename;
  });
  expect(cached()).toEqual([home, { ...work, color: "rose", name: "Office" }]);
});

test("a task save that answers while a rename is on its way leaves the new name on the tag's tasks", async () => {
  const rename = Promise.withResolvers<TagSelect>();
  const renamed = { ...work, name: "Office" };
  // The server lists the tag by its old name until the rename lands.
  let onServer = work;
  const call = mock((path: readonly string[]) => {
    if (path[0] === "tags") {
      return rename.promise;
    }
    return Promise.resolve(
      path[1] === "list"
        ? listOf([{ id: "tagged", tags: [home, onServer] }, untagged])
        : untagged
    );
  });
  const { tasks } = await setup(call);
  const listReads = () =>
    call.mock.calls.filter(([path]) => path[1] === "list").length;

  await act(async () => {
    tags.updateTag.mutate({ id: work.id, name: renamed.name });
    taskWrites.updateTask.mutate({
      id: untagged.id,
      scope: "this",
      task: { title: "Call" },
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
  expect(tasks()?.[0]).toEqual({ id: "tagged", tags: [home, renamed] });
  expect(listReads()).toBe(0);

  // The list is read once, after the last of the two saves.
  await act(async () => {
    onServer = renamed;
    rename.resolve(renamed);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
  expect(listReads()).toBe(1);
  expect(tasks()?.[0]).toEqual({ id: "tagged", tags: [home, renamed] });
});
