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

test("finds a tag as it's typed, and an apostrophe of either kind", () => {
  expect(titles("#health")).toEqual(titles("health"));
  const kims = [task("Kim’s gift"), task("Kims")];
  expect(searchTasks(kims, "kim's").todo).toEqual(kims.slice(0, 1));
});

test("each word can be anywhere: any order, part of a word, title, notes or tag", () => {
  expect(titles("pass").todo).toEqual(["Renew passport"]);
  expect(titles("passport renew").todo).toEqual(["Renew passport"]);
  expect(titles("renew photos").todo).toEqual(["Renew passport"]);
  expect(titles("health mom").todo).toEqual(["Call mom"]);
  expect(titles("renew mom").todo).toEqual([]);
});

test("the best match is first: in the title, then at the start of a word", () => {
  const found = (text: string) =>
    searchTasks(
      [
        task("Pay rent", { description: "Under the sink" }),
        task("Pay rent again", { description: "Deposit: same account" }),
        task("Order paper"),
        task("(Deep) clean"),
        task("Clean the oven, deep"),
        task("Deep clean"),
        task("Moment of silence"),
        task("Mom: call the doctor"),
      ],
      text
    ).todo.map(({ title }) => title);
  expect(found("de")).toEqual([
    "(Deep) clean",
    "Clean the oven, deep",
    "Deep clean",
    "Order paper",
    "Pay rent again",
    "Pay rent",
  ]);
  expect(found("deep clean")).toEqual([
    "(Deep) clean",
    "Deep clean",
    "Clean the oven, deep",
  ]);
  expect(found("mom")).toEqual(["Mom: call the doctor", "Moment of silence"]);
});

test("blank text and text nothing contains find nothing", () => {
  expect(titles("   ")).toEqual({ done: [], todo: [] });
  expect(titles("zebra")).toEqual({ done: [], todo: [] });
});

const notesOf = (description: string | null, search: string, title = "") =>
  matchedNotes({ description, title }, search);

test("shows the notes from a few words before what matched", () => {
  expect(notesOf("Ask about the late checkout", "late")).toBe(
    "Ask about the late checkout"
  );
  expect(
    notesOf(
      "The landlord said the deposit comes back within a month of the keys.",
      "month"
    )
  ).toBe("…comes back within a month of the keys.");
});

test("shows the notes as one line, with checklist items as their text", () => {
  expect(
    notesOf("- [x] Renew passport\n- [ ] Book flights\n\nIn March.", "book")
  ).toBe("Renew passport Book flights In March.");
});

test("shows the notes only for what the title lacks", () => {
  expect(notesOf("In March.", "april")).toBeNull();
  expect(notesOf(null, "april")).toBeNull();
  expect(notesOf("In March.", " ")).toBeNull();
  expect(notesOf("In March.", "march", "The March trip")).toBeNull();
  expect(notesOf("In March.", "march trip", "The trip")).toBe("In March.");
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
