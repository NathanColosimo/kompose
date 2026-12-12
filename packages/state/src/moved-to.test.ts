import { expect, test } from "bun:test";
import { movedTo } from "./moved-to";

test("have the moved row at its new place among the others", () => {
  expect(movedTo(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
  expect(movedTo(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  expect(movedTo(["a", "b", "c", "d"], 1, 1)).toEqual(["a", "b", "c", "d"]);
});
