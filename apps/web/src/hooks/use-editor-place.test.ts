/// <reference types="bun" />

import { expect, test } from "bun:test";
import { editorPlace } from "./use-editor-place";

const at = (left: number, top: number, width: number, height: number) => ({
  bottom: top + height,
  left,
  right: left + width,
  top,
});
const laptop = { height: 900, width: 1440 };
const phone = { height: 844, width: 390 };

test("beside a block with room there, right first", () => {
  expect(editorPlace(at(383, 400, 136, 80), laptop).side).toBe("right");
  expect(editorPlace(at(1290, 400, 136, 80), laptop).side).toBe("left");
  // The middle of three days, on a phone held sideways: a narrower editor.
  expect(
    editorPlace(at(353, 200, 239, 60), { height: 390, width: 844 })
  ).toEqual({ maxWidth: 341, side: "left" });
});

test("a new event's form keeps the later days in view where it can", () => {
  const tuesday = at(683, 400, 151, 80);
  expect(editorPlace(tuesday, laptop, true).side).toBe("left");
  // Over the task list only, a little narrower.
  const sunday = at(381, 400, 151, 80);
  expect(editorPlace(sunday, laptop, true)).toEqual({
    maxWidth: 369,
    side: "left",
  });
  const sundayWithoutTheList = at(113, 400, 189, 80);
  expect(editorPlace(sundayWithoutTheList, laptop, true).side).toBe("right");
});

test("below or above a block with no room beside it, scrolling to fit", () => {
  expect(editorPlace(at(112, 200, 1314, 40), laptop).side).toBe("bottom");
  expect(editorPlace(at(113, 700, 124, 40), phone).side).toBe("top");
  expect(editorPlace(at(113, 385, 124, 40), phone)).toEqual({
    maxHeight: 407,
    side: "bottom",
  });
});

test("over a block with no room around it, where its name still shows", () => {
  // 7:45 AM to 5 PM in the day view.
  expect(editorPlace(at(112, 148, 1314, 740), laptop)).toEqual({
    side: "right",
  });
  expect(editorPlace(at(113, 200, 124, 480), phone)).toEqual({
    side: "bottom",
  });
});
