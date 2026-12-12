/// <reference types="bun" />

import { expect, test } from "bun:test";
import { edgeScrollSpeed, isHeadedTo } from "./edge-scroll";

test("a block held near the grid's top or bottom scrolls it, faster nearer", () => {
  const grid = { bottom: 800, top: 200 };
  expect(edgeScrollSpeed({ ...grid, y: 500 })).toBe(0);
  expect(edgeScrollSpeed({ ...grid, y: 264 })).toBe(0);
  const near = edgeScrollSpeed({ ...grid, y: 760 });
  const nearer = edgeScrollSpeed({ ...grid, y: 790 });
  expect(near).toBeGreaterThan(0);
  expect(nearer).toBeGreaterThan(near);
  // Past the edge is as fast as at it.
  expect(edgeScrollSpeed({ ...grid, y: 900 })).toBe(
    edgeScrollSpeed({ ...grid, y: 800 })
  );
  expect(edgeScrollSpeed({ ...grid, y: 210 })).toBe(-nearer);
});

test("a block taken near an edge waits to be dragged toward it", () => {
  // Held still, or moved away, at the left edge.
  expect(isHeadedTo(-1, 0)).toBe(false);
  expect(isHeadedTo(-1, 30)).toBe(false);
  expect(isHeadedTo(-1, -12)).toBe(true);
  // Down toward the bottom edge, whatever the scroll's speed there.
  expect(isHeadedTo(600, 11)).toBe(false);
  expect(isHeadedTo(600, 40)).toBe(true);
  expect(isHeadedTo(0, 40)).toBe(false);
});
