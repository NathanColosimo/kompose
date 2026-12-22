/// <reference types="bun" />

import { expect, test } from "bun:test";
import { editorSide } from "./use-editor-side";

const at = (left: number, top: number, width: number, height: number) => ({
  bottom: top + height,
  left,
  right: left + width,
  top,
});
const laptop = { height: 900, width: 1440 };
const phone = { height: 844, width: 390 };

test("beside a block with room there, right first", () => {
  expect(editorSide(at(383, 400, 136, 80), laptop)).toBe("right");
  expect(editorSide(at(1290, 400, 136, 80), laptop)).toBe("left");
});

test("below or above a block with no room beside it", () => {
  expect(editorSide(at(113, 200, 124, 40), phone)).toBe("bottom");
  expect(editorSide(at(113, 700, 124, 40), phone)).toBe("top");
  expect(editorSide(at(112, 200, 1314, 40), laptop)).toBe("bottom");
});

test("over a block with no room around it, where its name still shows", () => {
  // 7:45 AM to 5 PM in the day view.
  expect(editorSide(at(112, 148, 1314, 740), laptop)).toBe("right");
  // The middle of three days, on a phone held sideways.
  expect(editorSide(at(304, 200, 240, 60), { height: 390, width: 844 })).toBe(
    "right"
  );
  expect(editorSide(at(113, 200, 124, 480), phone)).toBe("bottom");
});
