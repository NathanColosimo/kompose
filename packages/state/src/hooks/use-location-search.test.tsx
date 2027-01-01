import { afterEach, expect, jest, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import type { ReactTestRenderer } from "react-test-renderer";
import { act, create } from "react-test-renderer";
import { stateConfigAtom } from "../config";
import { setupReactAct } from "./setup-react-act";
import { useLocationSearch } from "./use-location-search";

setupReactAct();

let renderer: ReactTestRenderer | undefined;
let search: ReturnType<typeof useLocationSearch>;

function Harness({ query }: { query: string }) {
  search = useLocationSearch(query);
  return null;
}

afterEach(async () => {
  await act(() => renderer?.unmount());
  jest.useRealTimers();
});

test("the last results stay while more is typed, not once the field was emptied", async () => {
  jest.useFakeTimers();
  const boston = [{ name: "Boston" }];
  const call = mock()
    .mockResolvedValueOnce(boston)
    .mockReturnValue(Promise.withResolvers<never>().promise);
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({ call }),
  });
  const client = new QueryClient();
  const type = async (query: string) => {
    const element = (
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Harness query={query} />
        </QueryClientProvider>
      </Provider>
    );
    await act(() => {
      if (renderer) {
        renderer.update(element);
      } else {
        renderer = create(element);
      }
    });
    // The pause in typing, then the answer.
    for (const wait of [250, 1]) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      await act(() => {
        jest.advanceTimersByTime(wait);
      });
    }
  };

  await type("Bosto");
  expect(search.results.data).toEqual(boston as never);
  await type("Boston");
  expect(search.results.data).toEqual(boston as never);
  expect(search.results.isPlaceholderData).toBe(true);
  await type("");
  await type("Boulder");
  expect(call).toHaveBeenCalledTimes(3);
  expect(search.results.data).toBeUndefined();
});
