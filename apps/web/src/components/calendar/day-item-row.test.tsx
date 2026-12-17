import { expect, test } from "bun:test";
import { tagColors } from "@kompose/api/routers/tag/colors";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { stateConfigAtom } from "@kompose/state/config";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { orpc } from "@/utils/orpc";
import { DayItemRow } from "./day-item-row";

function renderTask(tags: TaskSelectDecoded["tags"]) {
  const date = Temporal.PlainDate.from("2026-12-13");
  const now = Temporal.Now.instant();
  const task: TaskSelectDecoded = {
    completedAt: null,
    createdAt: now,
    description: null,
    dueDate: null,
    durationMinutes: 30,
    id: "task",
    isException: false,
    links: [],
    parentTaskId: null,
    recurrence: null,
    seriesMasterId: null,
    startDate: date,
    startTime: null,
    status: "todo",
    subtaskPosition: 0,
    tags,
    title: "Pick up a gift",
    updatedAt: now,
    userId: "user",
  };
  const store = createStore();
  store.set(stateConfigAtom, { orpc });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <DayItemRow
          row={{ type: "allDayTask", item: { date, task } }}
          timeZone="UTC"
        />
      </QueryClientProvider>
    </Provider>
  );
}

test("a task with a date but no time has a colored checkbox and no all-day label", () => {
  const html = renderTask([]);
  expect(html).not.toContain("All day");
  expect(html).toContain("No time");
  expect(html).toContain(tagColors.sky.swatch);
});

test("the checkbox uses the tag color when available", () => {
  const now = Temporal.Now.instant().toString();
  const html = renderTask([
    {
      id: "tag",
      name: "Outdoors",
      icon: "Tag",
      color: "sage",
      userId: "user",
      createdAt: now,
      updatedAt: now,
    },
  ]);
  expect(html).toContain(tagColors.sage.swatch);
  expect(html).not.toContain(tagColors.sky.swatch);
});
