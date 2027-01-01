import { describe, expect, test } from "bun:test";
import { replaceInspected, splitRoutes } from "./inspected";

/** A stack from its route names; those after `|` are built, not open. */
function stack(spec: string) {
  const [open = "", built = ""] = spec.split("|");
  const routes = [...open.split(" "), ...built.split(" ").filter(Boolean)];
  return {
    index: open.split(" ").length - 1,
    routes: routes.map((name, key) => ({ key: String(key), name })),
  };
}

function names({ index, routes }: ReturnType<typeof stack>) {
  const open = routes.slice(0, index + 1).map((route) => route.name);
  const built = routes.slice(index + 1).map((route) => route.name);
  return [open.join(" "), built.join(" ")].filter(Boolean).join("|");
}

describe("splitRoutes", () => {
  test.each([
    ["(tabs)", "(tabs)", ""],
    ["(tabs) tag/[id] tag/[id]/tasks", "(tabs)", "tag/[id] tag/[id]/tasks"],
    // A page that would take the inspector's place isn't built ahead.
    ["(tabs)|task/[id]", "(tabs)", ""],
    ["(tabs) event|task/[id]", "(tabs)", "event"],
    ["(tabs) tag/[id]/tasks|task/[id]", "(tabs)", "tag/[id]/tasks|task/[id]"],
  ])("%s", (routes, base, inspected) => {
    const split = splitRoutes(stack(routes));
    expect([names(split.base), names(split.inspected)]).toEqual([
      base,
      inspected,
    ]);
  });
});

describe("replaceInspected", () => {
  test("the newly pushed event replaces the open one and keeps the preload", () => {
    const after = stack("(tabs) event event|task/[id]");
    expect(replaceInspected(stack("(tabs) event"), after)).toEqual({
      index: 1,
      routes: [
        { key: "0", name: "(tabs)" },
        { key: "2", name: "event" },
        { key: "3", name: "task/[id]" },
      ],
    });
  });

  test.each([
    ["(tabs)", "(tabs) event", null],
    ["(tabs) event", "(tabs) event task/[id]", "(tabs) task/[id]"],
    [
      "(tabs) tag/[id] tag/[id]/tasks",
      "(tabs) tag/[id] tag/[id]/tasks event",
      "(tabs) event",
    ],
    ["(tabs) tag/[id]", "(tabs) tag/[id] tag/[id]/tasks", null],
    ["(tabs) event", "(tabs)", null],
    ["(tabs) event", "(tabs) event|task/[id]", null],
    // A phone's stack can carry two open pages into the workspace. Neither
    // going back nor building ahead is a push that replaces either page.
    ["(tabs) event task/[id] tag/new", "(tabs) event task/[id]", null],
    ["(tabs) event task/[id]", "(tabs) event task/[id]|tag/new", null],
  ])("%s, then %s", (before, after, replaced) => {
    const result = replaceInspected(stack(before), stack(after));
    expect(result && names(result)).toBe(replaced);
  });
});
