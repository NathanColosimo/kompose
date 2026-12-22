import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CommandBar } from "./command-bar";
import { aroundCreate } from "./command-bar-found";

test("the closed command bar leaves no title or description on the dashboard", () => {
  expect(renderToStaticMarkup(<CommandBar />)).toBe("");
});

test("only a title with the text as typed that was there when typing began goes above the row that creates a task", () => {
  const { above, below } = aroundCreate(
    ["title", "words apart", "late", "notes"].map((key) => ({ key })),
    "call mom",
    new Map([
      ["title", "Call Mom about the trip"],
      ["words apart", "Mom: call the doctor"],
      ["notes", "Birthday"],
    ])
  );
  expect(above).toEqual([{ key: "title" }]);
  expect(below).toEqual([
    { key: "words apart" },
    { key: "notes" },
    { key: "late" },
  ]);
});
