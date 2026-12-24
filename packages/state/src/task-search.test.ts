/// <reference types="bun" />

import { expect, test } from "bun:test";
import { Temporal } from "temporal-polyfill";
import { matchedNotes, oncePerSeries, searchTasks } from "./task-search";

const task = (
  title: string,
  rest: {
    description?: string;
    status?: "done" | "todo";
    tags?: string[];
  } = {}
) => ({
  description: rest.description ?? null,
  status: rest.status ?? ("todo" as const),
  tags: (rest.tags ?? []).map((name) => ({ name })),
  title,
});

const tasks = [
  task("Book flights for Lisbon"),
  task("Call mom", { tags: ["Health"] }),
  task("Morning run", { status: "done", tags: ["Health"] }),
  task("Renew passport", { description: "Photos are in the Lisbon folder" }),
  task("Café with Zoë", { status: "done" }),
];

const titles = (text: string) => {
  const { done, todo } = searchTasks(tasks, text);
  return {
    done: done.map((each) => each.title),
    todo: todo.map((each) => each.title),
  };
};

test("finds text in a title, in notes and in a tag's name", () => {
  expect(titles("lisbon")).toEqual({
    done: [],
    todo: ["Book flights for Lisbon", "Renew passport"],
  });
  expect(titles("health")).toEqual({
    done: ["Morning run"],
    todo: ["Call mom"],
  });
});

test("ignores case, accents and spaces around the text", () => {
  expect(titles("  CAFE ").done).toEqual(["Café with Zoë"]);
  expect(titles("zoë").done).toEqual(["Café with Zoë"]);
  expect(titles("Zoe").done).toEqual(["Café with Zoë"]);
});

test("matches part of a word, and the whole text rather than each word", () => {
  expect(titles("pass").todo).toEqual(["Renew passport"]);
  expect(titles("passport renew").todo).toEqual([]);
});

test("blank text and text nothing contains find nothing", () => {
  expect(titles("   ")).toEqual({ done: [], todo: [] });
  expect(titles("zebra")).toEqual({ done: [], todo: [] });
});

test("shows the notes from a few words before what matched", () => {
  expect(matchedNotes("Ask about the late checkout", "late")).toBe(
    "Ask about the late checkout"
  );
  expect(
    matchedNotes(
      "The landlord said the deposit comes back within a month of the keys.",
      "month"
    )
  ).toBe("…comes back within a month of the keys.");
});

test("shows the notes as one line, with checklist items as their text", () => {
  expect(
    matchedNotes(
      "- [x] Renew passport\n- [ ] Book flights\n\nIn March.",
      "book"
    )
  ).toBe("Renew passport Book flights In March.");
});

test("notes that don't hold the text show nothing", () => {
  expect(matchedNotes("In March.", "april")).toBeNull();
  expect(matchedNotes(null, "april")).toBeNull();
  expect(matchedNotes("In March.", " ")).toBeNull();
});

test("a repeating task is listed once, at its next open time", () => {
  const each = (
    seriesMasterId: string | null,
    day: string,
    isDone = false
  ) => ({
    seriesMasterId,
    startDate: Temporal.PlainDate.from(day),
    status: isDone ? ("done" as const) : ("todo" as const),
  });
  const once = each(null, "2026-11-01");
  const next = each("rent", "2027-01-01");
  expect(
    oncePerSeries(
      [
        each("rent", "2027-02-01"),
        each("rent", "2026-11-01"),
        each("rent", "2026-12-02", true),
        next,
        once,
        each("ended", "2026-10-01"),
      ],
      Temporal.PlainDate.from("2026-12-02")
    )
  ).toEqual([next, once]);
});
