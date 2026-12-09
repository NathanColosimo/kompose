import { describe, expect, test } from "bun:test";
import { menuPlace } from "./menu-place";

const window = { height: 1032, width: 1376 };
const block = { height: 90, itemCount: 4, top: 340, width: 120 };

describe("menuPlace", () => {
  test("opens to the right where the menu fits there", () => {
    expect(menuPlace({ ...block, window, x: 980 })).toEqual({ beside: 244 });
  });

  test("opens to the left where it fits only there", () => {
    expect(menuPlace({ ...block, window, x: 1140 })).toEqual({
      beside: -124,
    });
  });

  test("opens over a view with room on neither side", () => {
    expect(menuPlace({ ...block, width: 1200, window, x: 100 })).toEqual({
      from: undefined,
    });
  });

  test("opens above a wide view near the bottom", () => {
    expect(
      menuPlace({ ...block, top: 900, width: 1200, window, x: 100 })
    ).toEqual({ from: { height: 1, width: 1200, x: 0, y: -42 } });
  });
});
