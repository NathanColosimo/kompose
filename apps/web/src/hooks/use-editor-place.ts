import { useAtomValue } from "jotai";
import type { RefObject } from "react";
import { useLayoutEffect, useState } from "react";
import { isNarrowViewportAtom } from "@/state/sidebar";

/** The widest editor (420px), its gap and the window's margin. */
const EDITOR_ROOM = 432;

/** Beside the whole day of `block`, or beside the block where the day has no room. */
function placeBeside(block: Element, first: "left" | "right") {
  const blockRect = block.getBoundingClientRect();
  const dayRect = block.closest("[data-day-column]")?.getBoundingClientRect();
  const sides = [first, first === "left" ? "right" : "left"] as const;
  for (const rect of [dayRect ?? blockRect, blockRect]) {
    for (const side of sides) {
      const room = side === "left" ? rect.left : window.innerWidth - rect.right;
      if (room >= EDITOR_ROOM) {
        return { side, sideOffset: 4 + Math.abs(rect[side] - blockRect[side]) };
      }
    }
  }
  return { side: "right", sideOffset: 4 } as const;
}

/**
 * Where an editor opens, as props for its `PopoverContent`. It stays on that
 * side until it closes, and never covers the rest of the day it's for.
 */
export function useEditorPlace(
  isOpen: boolean,
  blockRef: RefObject<Element | null>,
  first: "left" | "right" = "right"
) {
  const isNarrow = useAtomValue(isNarrowViewportAtom);
  const [place, setPlace] = useState<ReturnType<typeof placeBeside>>();
  useLayoutEffect(() => {
    if (isOpen && blockRef.current) {
      setPlace(placeBeside(blockRef.current, first));
    }
  }, [blockRef, first, isOpen]);
  // A phone has no room beside a block. Elsewhere, with no room on either side
  // (a block as wide as the Day view), "shift" slides the editor over the
  // block's end; Radix's default would leave it half outside the window.
  return isNarrow
    ? ({ side: "bottom" } as const)
    : ({ collisionStrategy: "shift", ...place } as const);
}

/**
 * `rect`, to hold an open editor by when a form of another height takes its
 * form's place: near the window's bottom, a shorter one would drop back to
 * where `rect` is, away from under the pointer.
 */
export function holdTop(rect: DOMRect, editor: HTMLElement | null) {
  return editor?.dataset.side === "left" || editor?.dataset.side === "right"
    ? new DOMRect(
        rect.x,
        editor.getBoundingClientRect().top,
        rect.width,
        rect.height
      )
    : rect;
}
