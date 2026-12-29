import { expect, mock, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { stateConfigAtom } from "@kompose/state/config";
import { createORPCClient } from "@orpc/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getDefaultStore } from "jotai";

mock.module("@/components/ui/undo-notice", () => ({
  UndoNotice: () => null,
  useUndoNotice: () => ({ notice: null }),
}));
const { useTaskTicks } = await import("./use-task-ticks");

function Lists() {
  useTaskTicks();
  return null;
}

// The list is new after every change to a task, and so would every row be.
test("ticking tasks holds no query", () => {
  const client = new QueryClient();
  getDefaultStore().set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({ call: mock() }),
  });
  // The native workspace ships React DOM without its optional type package.
  require("react-dom/server").renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Lists />
    </QueryClientProvider>
  );
  expect(client.getQueryCache().getAll()).toEqual([]);
});
