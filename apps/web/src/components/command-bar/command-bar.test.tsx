import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CommandBar } from "./command-bar";

test("the closed command bar leaves no title or description on the dashboard", () => {
  expect(renderToStaticMarkup(<CommandBar onPick={() => undefined} />)).toBe(
    ""
  );
});
