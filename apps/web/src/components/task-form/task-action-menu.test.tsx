import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import type { Task } from "@kompose/api/routers/task/contract";
import { stateConfigAtom } from "@kompose/state/config";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Temporal } from "temporal-polyfill";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { orpc } from "@/utils/orpc";
import { TaskActionMenu } from "./task-action-menu";
import { TaskEditPopover } from "./task-edit-popover";

const now = Temporal.Now.instant();
const task: Task = {
  completedAt: null,
  createdAt: now,
  description: null,
  dueDate: null,
  durationMinutes: 30,
  id: "gift",
  isException: false,
  links: [],
  parentTaskId: null,
  recurrence: null,
  seriesMasterId: null,
  startDate: null,
  startTime: null,
  status: "todo",
  subtaskPosition: 0,
  tags: [],
  title: "Pick up a gift",
  updatedAt: now,
  userId: "user",
};

const built = mock();
function Button() {
  useMountEffect(() => built());
  return null;
}
function Row() {
  return (
    <TaskActionMenu
      editorButtonRef={useRef(null)}
      surface="sidebar"
      task={task}
    >
      <TaskEditPopover surface="sidebar" task={task}>
        <Button />
      </TaskEditPopover>
    </TaskActionMenu>
  );
}

// Enough of a page for React and Radix, because no elements are drawn.
const page = {
  document: Object.assign(new EventTarget(), { nodeType: 9 }),
  IS_REACT_ACT_ENVIRONMENT: true,
  window: { clearTimeout, HTMLIFrameElement: class {} },
};
beforeAll(() => {
  Object.assign(globalThis, page);
});
afterAll(() => {
  for (const name of Object.keys(page)) {
    Reflect.deleteProperty(globalThis, name);
  }
});

test("a row's button is built once, so the list's Tab stop stays on it", () => {
  const store = createStore();
  store.set(stateConfigAtom, { orpc });
  const root = createRoot(page.document as unknown as Document);
  act(() =>
    root.render(
      <Provider store={store}>
        <QueryClientProvider client={new QueryClient()}>
          <Row />
        </QueryClientProvider>
      </Provider>
    )
  );
  expect(built).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
