import { expect, test } from "bun:test";
import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { createORPCErrorFromJson } from "@orpc/client";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { Temporal } from "temporal-polyfill";
import { TASKS_QUERY_KEY } from "../atoms/tasks";
import type { StateConfig } from "../config";
import type { TaskQuestion, TaskUpdateVariables } from "./use-tasks";
import {
  questionBeforeUpdate,
  reorderSubtasksMutationOptions,
  updateTaskMutationOptions,
} from "./use-tasks";

const created = Temporal.Instant.from("2026-12-01T09:00:00Z");
const date = (day: number) =>
  Temporal.PlainDate.from({ day, month: 12, year: 2026 });

function makeTask(overrides: Partial<TaskSelectDecoded>): TaskSelectDecoded {
  return {
    createdAt: created,
    description: null,
    dueDate: null,
    durationMinutes: 30,
    id: "task",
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
    title: "Task",
    updatedAt: created,
    userId: "user",
    ...overrides,
  };
}

const project = makeTask({
  dueDate: date(20),
  id: "01a27172-2ebd-70a8-9997-3ab41a0c5581",
  startDate: date(10),
  title: "English project 4",
});
const outline = makeTask({
  id: "01a27172-2ebd-70a8-9997-3ab41ad1cd52",
  parentTaskId: project.id,
  startDate: date(11),
  title: "Outline",
});

/** An update against a cache of the project and its subtask. */
async function update(
  variables: TaskUpdateVariables,
  answer: () => Promise<unknown>
) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(TASKS_QUERY_KEY, [project, outline]);
  const sent: unknown[] = [];
  const whileSent: (TaskSelectDecoded[] | undefined)[] = [];
  const told: Error[] = [];
  const asked: TaskQuestion[] = [];
  const orpc = {
    tasks: {
      update: (input: unknown) => {
        sent.push(input);
        whileSent.push(
          queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY)
        );
        return answer();
      },
    },
  } as unknown as StateConfig["orpc"];
  const observer = new MutationObserver(
    queryClient,
    updateTaskMutationOptions(queryClient, {
      ask: (question) => asked.push(question),
      notifyError: (error) => told.push(error),
      orpc,
      tags: [],
    })
  );
  await observer.mutate(variables).catch(() => undefined);
  return {
    after: queryClient.getQueryData<TaskSelectDecoded[]>(TASKS_QUERY_KEY),
    asked,
    sent,
    told,
    whileSent,
  };
}

const unanswered = () => new Promise<never>(() => undefined);

test("a subtask moved outside its parent is refused without sending", async () => {
  const { after, sent, told } = await update(
    { id: outline.id, scope: "this", task: { startDate: date(21) } },
    unanswered
  );
  expect(sent).toEqual([]);
  expect(told).toHaveLength(1);
  expect(told[0]?.message).toStartWith("Outside English project 4 range: ");
  expect(after).toEqual([project, outline]);
});

test("a parent's dates the server refuses for its subtasks roll back and ask", async () => {
  const shrink: TaskUpdateVariables = {
    id: project.id,
    scope: "this",
    task: { startDate: date(15) },
  };
  const subtasks = [{ id: outline.id, title: "Outline" }];
  const { after, asked, told } = await update(shrink, () =>
    // As the client reads the server's answer.
    Promise.reject(
      createORPCErrorFromJson({
        code: "SUBTASKS_OUTSIDE_PARENT",
        data: { subtasks },
        defined: true,
        message: "The new dates would leave subtasks outside them.",
      })
    )
  );
  expect(told).toEqual([]);
  expect(asked).toEqual([
    { kind: "moveSubtasksInside", subtasks, update: shrink },
  ]);
  expect(after).toEqual([project, outline]);
});

test("moving subtasks inside moves them in the cache while the save is out", async () => {
  const { sent, whileSent } = await update(
    {
      id: project.id,
      moveSubtasksInside: true,
      scope: "this",
      task: { startDate: date(15) },
    },
    () => Promise.resolve([])
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ moveSubtasksInside: true });
  expect(whileSent[0]?.map((task) => task.startDate?.toString())).toEqual([
    "2026-12-15",
    "2026-12-15",
  ]);
});

test("finishing a parent with completeOpenSubtasks finishes them in the cache while the save is out", async () => {
  const { whileSent } = await update(
    {
      completeOpenSubtasks: true,
      id: project.id,
      scope: "this",
      task: { status: "done" },
    },
    () => Promise.resolve([])
  );
  expect(whileSent[0]?.map((task) => task.status)).toEqual(["done", "done"]);
});

test("a parent's new dates that leave subtasks outside ask before sending", () => {
  const rename = { title: "English project 5" };
  const shrink: TaskUpdateVariables = {
    id: project.id,
    scope: "this",
    task: { ...rename, startDate: date(15) },
  };
  expect(questionBeforeUpdate([project, outline], shrink)).toEqual({
    kind: "moveSubtasksInside",
    subtasks: [{ id: outline.id, title: "Outline" }],
    update: shrink,
  });
  // Answered, or dates that keep the subtask inside: sent as it is.
  expect(
    questionBeforeUpdate([project, outline], {
      ...shrink,
      moveSubtasksInside: false,
    })
  ).toBeNull();
  expect(
    questionBeforeUpdate([project, outline], {
      ...shrink,
      task: { ...rename, startDate: date(11) },
    })
  ).toBeNull();
  // Starting after its due date, as "Do today" does to an overdue parent:
  // no day fits, so it's refused before sending instead.
  expect(
    questionBeforeUpdate([project, outline], {
      ...shrink,
      task: { startDate: date(21) },
    })
  ).toBeNull();
});

test("a reorder queued behind adding a subtask leaves out the new one's stand-in ID", async () => {
  const draft = makeTask({
    id: "01a27172-2ebd-70a8-9997-3ab41a0c5583",
    parentTaskId: project.id,
    title: "Draft",
  });
  const queryClient = new QueryClient();
  // The add has landed: its stand-in is gone from the cache.
  queryClient.setQueryData(TASKS_QUERY_KEY, [project, outline, draft]);
  const sent: unknown[] = [];
  const orpc = {
    tasks: {
      reorderSubtasks: (input: unknown) => {
        sent.push(input);
        return Promise.resolve([]);
      },
    },
  } as unknown as StateConfig["orpc"];
  await new MutationObserver(
    queryClient,
    reorderSubtasksMutationOptions(queryClient, {
      notifyError: () => undefined,
      orpc,
    })
  ).mutate({
    parentTaskId: project.id,
    subtaskIds: [draft.id, "stand-in", outline.id],
  });
  expect(sent).toEqual([
    { parentTaskId: project.id, subtaskIds: [draft.id, outline.id] },
  ]);
});
