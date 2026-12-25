import { afterEach, expect, test } from "bun:test";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { stateConfigAtom } from "@kompose/state/config";
import { useTaskMutations } from "@kompose/state/hooks/use-tasks";
import { createORPCClient } from "@orpc/client";
import {
  focusManager,
  onlineManager,
  QueryClientProvider,
} from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { createAppQueryClient } from "@/utils/orpc";
import { useLastAdd } from "./use-last-add";

afterEach(() => {
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

let createTask: ReturnType<typeof useTaskMutations>["createTask"];
let last: ReturnType<typeof useLastAdd>;
function Popup({ seenAt }: { seenAt: number }) {
  ({ createTask } = useTaskMutations());
  last = useLastAdd(seenAt);
  return null;
}

test("offline, the desktop popup keeps new tasks, shows them again, and sends them while it's hidden", async () => {
  const saved: unknown[] = [];
  const bothSaved = Promise.withResolvers<void>();
  const store = createStore();
  store.set(stateConfigAtom, {
    orpc: createORPCClient<AppRouterClient>({
      call: (path, input) => {
        if (path.join(".") === "tasks.create" && saved.push(input) === 2) {
          bothSaved.resolve();
        }
        return Promise.resolve([]);
      },
    }),
  });
  const client = createAppQueryClient({ isCommandBarWindow: true });
  client.mount();
  const openPopup = (seenAt: number) =>
    renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={client}>
          <Popup seenAt={seenAt} />
        </QueryClientProvider>
      </Provider>
    );

  onlineManager.setOnline(false);
  openPopup(0);
  createTask.mutate({ title: "Buy milk" });
  createTask.mutate({ title: "Call mom" });
  // Until both wait. Before that, they'd just be sent, without having waited.
  await new Promise((resolve) => setTimeout(resolve));
  focusManager.setFocused(false);
  openPopup(Date.now() + 1);
  expect(last).toMatchObject({
    added: { task: { title: "Call mom" } },
    waiting: 2,
  });
  expect(saved).toEqual([]);

  onlineManager.setOnline(true);
  await bothSaved.promise;
  expect(saved).toMatchObject([{ title: "Buy milk" }, { title: "Call mom" }]);
  client.unmount();
});
