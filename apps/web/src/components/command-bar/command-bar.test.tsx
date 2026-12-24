import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CommandBar } from "./command-bar";
import { aroundCreate } from "./command-bar-found";

test("the closed command bar leaves no title or description on the dashboard", () => {
  expect(renderToStaticMarkup(<CommandBar />)).toBe("");
});

test("only a title match that was there when typing began goes above the row that creates a task", () => {
  const found = (key: string, title: string) => ({ key, title });
  const { above, below } = aroundCreate(
    [
      found("notes", "Dentist"),
      found("title", "Renew the insurance"),
      found("late notes", "Budget call"),
      found("late title", "Insurance review"),
    ],
    "insurance",
    new Map([
      ["notes", "Dentist"],
      ["title", "Renew the insurance"],
    ])
  );
  expect(above.map(({ key }) => key)).toEqual(["title"]);
  expect(below.map(({ key }) => key)).toEqual([
    "notes",
    "late title",
    "late notes",
  ]);
});
