import { describe, expect, test } from "bun:test";
import { replaceInspected, splitRoutes } from "./inspected";

/** A stack from its route names; those after `|` are built, not open. */
function stack(spec: string) {
  const [open, built = ""] = spec.split("|");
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
  test.each([
    ["(tabs)", "(tabs) event", null],
    ["(tabs) event", "(tabs) event task/[id]", "(tabs) task/[id]"],
    [
      "(tabs) tag/[id] tag/[id]/tasks",
      "(tabs) tag/[id] tag/[id]/tasks event",
      "(tabs) event",
    ],
    ["(tabs) tag/[id]", "(tabs) tag/[id] tag/[id]/tasks", null],
    ["(tabs) event", "(tabs) event event|task/[id]", "(tabs) event|task/[id]"],
    ["(tabs) event", "(tabs)", null],
    ["(tabs) event", "(tabs) event|task/[id]", null],
  ])("%s, then %s", (before, after, replaced) => {
    const result = replaceInspected(stack(before), stack(after));
    expect(result && names(result)).toBe(replaced);
  });
});

describe("a subtask's page opened from its parent's", () => {
  const task = (key: string, params: Record<string, string>) => ({
    key,
    name: "task/[id]",
    params,
  });
  const tabs = { key: "0", name: "(tabs)" };
  const project = task("1", { id: "project" });
  const outline = task("2", { id: "outline", over: "project" });

  test("stacks over the parent instead of taking its place", () => {
    expect(
      replaceInspected(
        { index: 1, routes: [tabs, project] },
        { index: 2, routes: [tabs, project, outline] }
      )
    ).toBeNull();
    // Built ahead of the press, it's built in the inspector.
    expect(
      splitRoutes({ index: 1, routes: [tabs, project, outline] }).inspected
        .routes
    ).toEqual([project, outline]);
  });

  test("a new subtask's page stacks over its parent too", () => {
    const adding = {
      key: "2",
      name: "task/new",
      params: { over: "project", parentId: "project" },
    };
    expect(
      replaceInspected(
        { index: 1, routes: [tabs, project] },
        { index: 2, routes: [tabs, project, adding] }
      )
    ).toBeNull();
  });

  test("another task's page still takes the inspector's place", () => {
    const errand = task("2", { id: "errand" });
    const elsewhere = task("2", { id: "outline", over: "another" });
    for (const other of [errand, elsewhere]) {
      expect(
        replaceInspected(
          { index: 1, routes: [tabs, project] },
          { index: 2, routes: [tabs, project, other] }
        )?.routes
      ).toEqual([tabs, other]);
    }
  });
});
