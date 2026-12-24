import { afterAll, expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { queryClientAtom } from "jotai-tanstack-query";
import { act, create } from "react-test-renderer";
import { TASKS_QUERY_KEY, tasksQueryAtom } from "../atoms/tasks";
import { stateConfigAtom } from "../config";
import { useTaskSections } from "./use-task-sections";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(() => {
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

let isLoading: boolean;
function Inbox() {
  ({ isLoading } = useTaskSections().tasksQuery);
  return null;
}

test("a list is still loading while its tasks are in but its rows aren't", () => {
  const client = new QueryClient();
  const store = createStore();
  store.set(queryClientAtom, client);
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: () => new Promise(() => undefined),
    }),
  });
  store.sub(tasksQueryAtom, () => undefined);
  // The rows hear of it once this has run.
  client.setQueryData(TASKS_QUERY_KEY, []);
  act(() => {
    create(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Inbox />
        </QueryClientProvider>
      </Provider>
    );
  });
  expect(isLoading).toBe(true);
});
