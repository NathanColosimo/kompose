import { useState } from "react";

type Side = "right" | "left" | "bottom" | "top";

/** The new event form as it opens, the largest editor, with its margins. */
const ROOM = { height: 466, width: 432 };
/** What's left of a block whose name can still be read. */
const NAME_WIDTH = 100;

/**
 * The side of its block with room for a whole editor. In the day view, on a
 * phone and in a low window there may be none, and Radix slides the editor
 * over the block (`collisionStrategy="shift"`): over its right end if its
 * name still shows then, else over its lower part.
 */
export function editorSide(
  block: Pick<DOMRect, "bottom" | "left" | "right" | "top">,
  view: { height: number; width: number }
): Side {
  if (view.width - block.right >= ROOM.width) {
    return "right";
  }
  if (block.left >= ROOM.width) {
    return "left";
  }
  if (view.height - block.bottom >= ROOM.height) {
    return "bottom";
  }
  if (block.top >= ROOM.height) {
    return "top";
  }
  return view.width - ROOM.width - block.left >= NAME_WIDTH
    ? "right"
    : "bottom";
}

/**
 * The side an editor opens on, and where its block was then. Both are kept
 * until it closes: an editor mustn't jump while someone is in it.
 */
export function useEditorSide(open: boolean, getBlock: () => Element | null) {
  const [opened, setOpened] = useState<{ block: DOMRect | null; side: Side }>({
    block: null,
    side: "right",
  });
  const element = open && !opened.block ? getBlock() : null;
  if (element) {
    const block = element.getBoundingClientRect();
    const { innerHeight: height, innerWidth: width } = window;
    setOpened({ block, side: editorSide(block, { height, width }) });
  } else if (!open && opened.block) {
    // The side stays while the editor fades out.
    setOpened({ block: null, side: opened.side });
  }
  return opened;
}
