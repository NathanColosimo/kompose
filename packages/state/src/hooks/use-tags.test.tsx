import { afterAll, afterEach, expect, mock, test } from "bun:test";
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
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { useTags } from "./use-tags";
import { useTasksQuery } from "./use-tasks";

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

function Harness() {
  tags = useTags();
  useTasksQuery();
  return null;
}

afterEach(async () => {
  await act(() => renderer?.unmount());
});

test.each(["update", "delete"])(
  "a tag %s shows on its tasks before the server answers, and a failed one keeps another tag's saved rename",
  async (operation) => {
    const pending = Promise.withResolvers<never>();
    const renamed = { ...home, name: "Yard" };
    const call = mock()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(renamed)
      // A list read after the last save, which must not stand in for the
      // rollback below.
      .mockReturnValue(new Promise(() => undefined));
    const client = new QueryClient();
    client.setQueryData(TAGS_QUERY_KEY, [home, work]);
    const untagged = { id: "untagged", tags: [] };
    client.setQueryData(TASKS_QUERY_KEY, [
      { id: "tagged", tags: [work, home] },
      untagged,
    ]);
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
    const cached = () => client.getQueryData(TAGS_QUERY_KEY);
    const tasks = () => client.getQueryData<unknown[]>(TASKS_QUERY_KEY);

    await act(async () => {
      const first =
        operation === "update"
          ? tags.updateTag.mutateAsync({ id: work.id, color: "rose" })
          : tags.deleteTag.mutateAsync(work.id);
      await tags.updateTag.mutateAsync({ id: home.id, name: renamed.name });
      const changed =
        operation === "update" ? [{ ...work, color: "rose" }] : [];
      expect(cached()).toEqual([...changed, renamed]);
      expect(tasks()).toEqual([
        { id: "tagged", tags: [...changed, renamed] },
        untagged,
      ]);
      expect(tasks()?.[1]).toBe(untagged);
      // No list is read again while the first save is on its way.
      expect(call).toHaveBeenCalledTimes(2);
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
