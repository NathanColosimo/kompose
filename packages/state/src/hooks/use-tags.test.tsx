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
