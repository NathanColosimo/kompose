/// <reference types="bun" />

import { expect, test } from "bun:test";
import { matchedNotes, searchTasks } from "./task-search";

const task = (
  title: string,
  rest: {
    checklist?: string[];
    description?: string;
    status?: "done" | "todo";
    tags?: string[];
  } = {}
) => ({
  checklist: (rest.checklist ?? []).map((text) => ({ done: false, text })),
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
  task("Groceries", { checklist: ["Oat milk", "Eggs"] }),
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

test("finds a checklist item, and words from two items", () => {
  expect(titles("oat m").todo).toEqual(["Groceries"]);
  expect(titles("milk eggs").todo).toEqual(["Groceries"]);
});

test("ignores case, accents and spaces around the text", () => {
  expect(titles("  CAFE ").done).toEqual(["Café with Zoë"]);
  expect(titles("zoë").done).toEqual(["Café with Zoë"]);
  expect(titles("Zoe").done).toEqual(["Café with Zoë"]);
});

test("matches part of a word, and every word in any order and place", () => {
  expect(titles("pass").todo).toEqual(["Renew passport"]);
  expect(titles("passport renew").todo).toEqual(["Renew passport"]);
  expect(titles("lisbon renew").todo).toEqual(["Renew passport"]);
  expect(titles("passport zebra").todo).toEqual([]);
});

test("blank text and text nothing contains find nothing", () => {
  expect(titles("   ")).toEqual({ done: [], todo: [] });
  expect(titles("zebra")).toEqual({ done: [], todo: [] });
});

/** What a result shows under its title. */
const line = (description: string | null, text: string, checklist?: string[]) =>
  matchedNotes(
    task("Trip", { checklist, description: description ?? undefined }),
    text
  );

test("shows the notes from a few words before what matched", () => {
  expect(line("Ask about the late checkout", "late")).toBe(
    "Ask about the late checkout"
  );
  expect(
    line(
      "The landlord said the deposit comes back within a month of the keys.",
      "month"
    )
  ).toBe("…comes back within a month of the keys.");
});

test("shows the checklist and notes as one line", () => {
  expect(line("In\nMarch.", "book", ["Renew passport", "Book flights"])).toBe(
    "Renew passport Book flights In March."
  );
  expect(line(null, "book", ["Book flights"])).toBe("Book flights");
});

test("a checklist and notes that don't hold the text show nothing", () => {
  expect(line("In March.", "april", ["Book flights"])).toBeNull();
  expect(line(null, "april")).toBeNull();
  expect(line("In March.", " ")).toBeNull();
});
