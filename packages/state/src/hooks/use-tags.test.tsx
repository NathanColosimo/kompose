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
import { TAGS_QUERY_KEY, tagsQueryOptions } from "../atoms/tags";
import { stateConfigAtom } from "../config";
import { useTags } from "./use-tags";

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
  return null;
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

    await act(async () => {
      const first =
        operation === "update"
          ? tags.updateTag.mutateAsync({ id: work.id, color: "rose" })
          : tags.deleteTag.mutateAsync(work.id);
      await tags.updateTag.mutateAsync({ id: home.id, name: renamed.name });
      expect(cached()).toEqual(
        operation === "update"
          ? [{ ...work, color: "rose" }, renamed]
          : [renamed]
      );
      pending.reject(new Error("failed"));
      await expect(first).rejects.toThrow("failed");
    });
    expect(cached()).toEqual([work, renamed]);
  }
);

test("a tag picked a second color keeps it when the first is saved and the list reloads", async () => {
  let saved = home;
  const saves: ((color: TagSelect["color"]) => void)[] = [];
  const call = mock((path: string[]) =>
    path[1] === "update"
      ? new Promise((resolve) => {
          saves.push((next) => {
            saved = { ...home, color: next };
            resolve(saved);
          });
        })
      : Promise.resolve([saved])
  );
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } },
  });
  client.setQueryData(TAGS_QUERY_KEY, [home]);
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
  const color = () =>
    client.getQueryData<TagSelect[]>(TAGS_QUERY_KEY)?.[0]?.color;

  await act(() => tags.updateTag.mutate({ id: home.id, color: "rose" }));
  await act(() => tags.updateTag.mutate({ id: home.id, color: "sky" }));
  await act(() => saves[0]?.("rose"));
  expect(color()).toBe("sky");
  await act(() => client.invalidateQueries({ queryKey: TAGS_QUERY_KEY }));
  expect(color()).toBe("sky");
  await act(() => saves[1]?.("sky"));
  expect(color()).toBe("sky");
});

test("a lowercase tag stays in its place when the database sorts capitals first", async () => {
  const errands = { ...home, id: uuidv7(), name: "errands" };
  const orpc = createORPCClient<AppRouterClient>({
    call: () => Promise.resolve([home, work, errands]),
  });
  const list = await new QueryClient().query(tagsQueryOptions(orpc));
  expect(list.map(({ name }) => name)).toEqual(["errands", "Home", "Work"]);
});
