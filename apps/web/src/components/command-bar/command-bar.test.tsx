import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { CommandBar } from "./command-bar";
import { commandsNamed, dayNamed } from "./command-bar-commands";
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

test.each([
  ["jan 12", "2027-01-12"],
  ["dec 1", "2026-12-01"],
  ["12 january 2027", "2027-01-12"],
  ["tue, jan 12", "2027-01-12"],
  ["1/12", "2027-01-12"],
  ["the 15th", "2027-01-15"],
  ["next friday", "2026-12-25"],
  ["sunday roast", undefined],
  // The date reader corrects these to Sunday, Easter and Tuesday.
  ["subway", undefined],
  ["esther", undefined],
  ["tubes", undefined],
  ["march", undefined],
  ["friday 3pm", undefined],
  ["jan 12-15", undefined],
  ["30m", undefined],
])("%p names the day %p", (text, day) => {
  const now = Temporal.ZonedDateTime.from("2026-12-24T10:20[America/New_York]");
  expect(dayNamed(text, now)?.toString()).toBe(day);
});

test("the start of Log out doesn't go where Enter would sign you out", () => {
  const logOut = { label: "Log out", names: ["log out", "sign out"] };
  expect(commandsNamed([logOut], "log")).toEqual({
    above: [],
    below: [logOut],
  });
  expect(commandsNamed([logOut], "log out").above).toEqual([logOut]);
  expect(commandsNamed([logOut], "log out of the old laptop")).toEqual({
    above: [],
    below: [],
  });
});
