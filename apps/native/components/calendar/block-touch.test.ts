/// <reference types="bun" />

import { expect, test } from "bun:test";
import { touchSlops } from "./block-touch";

test("a short block alone is 32pt tall to the touch", () => {
  expect(touchSlops([{ bottom: 114, id: "a", top: 100 }]).get("a")).toEqual({
    bottom: 9,
    top: 9,
  });
});

test("the slop stops at a block above and goes below instead", () => {
  const slops = touchSlops([
    { bottom: 96, id: "long", top: 0 },
    { bottom: 114, id: "short", top: 100 },
  ]);
  expect(slops.get("short")).toEqual({ bottom: 14, top: 4 });
});

test("two short blocks share the gap between them", () => {
  const slops = touchSlops([
    { bottom: 114, id: "a", top: 100 },
    { bottom: 134, id: "b", top: 120 },
  ]);
  expect(slops.get("a")).toEqual({ bottom: 3, top: 15 });
  expect(slops.get("b")).toEqual({ bottom: 15, top: 3 });
});

test("a short block drawn over a long one keeps its whole slop", () => {
  const slops = touchSlops([
    { bottom: 400, id: "long", top: 0 },
    { bottom: 114, id: "short", top: 100 },
  ]);
  expect(slops.get("short")).toEqual({ bottom: 9, top: 9 });
});
