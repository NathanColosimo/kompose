import { useState } from "react";

interface Place {
  /** The room above or below the block, for an editor that scrolls in it. */
  maxHeight?: number;
  side: "right" | "left" | "bottom" | "top";
}

/** The new event form as it opens. */
const EDITOR = { height: 454, width: 420 };
/** An editor from its title down to its times. Less than that is no use. */
const SHORTEST_EDITOR = 280;
/** The popover's gap to its block and to the window's edge. */
const MARGINS = 12;
/** What's left of a block whose name can still be read. */
const NAME_WIDTH = 100;

/**
 * Where an editor goes, by the room around its block: beside it, else below
 * or above. In the day view, on a phone and in a low window there may be too
 * little for either. Without a `maxHeight`, Radix then slides the editor over
 * the block (`collisionStrategy="shift"`).
 */
export function editorPlace(
  block: Pick<DOMRect, "bottom" | "left" | "right" | "top">,
  view: { height: number; width: number }
): Place {
  const width = EDITOR.width + MARGINS;
  if (view.width - block.right >= width) {
    return { side: "right" };
  }
  if (block.left >= width) {
    return { side: "left" };
  }
  const above = block.top - MARGINS;
  const below = view.height - block.bottom - MARGINS;
  const upright: Required<Place> =
    below >= Math.min(above, EDITOR.height)
      ? { maxHeight: below, side: "bottom" }
      : { maxHeight: above, side: "top" };
  if (upright.maxHeight >= EDITOR.height) {
    return upright;
  }
  // Over the block's right end, if its name still shows.
  if (view.width - width - block.left >= NAME_WIDTH) {
    return { side: "right" };
  }
  return upright.maxHeight >= SHORTEST_EDITOR ? upright : { side: "bottom" };
}

/**
 * An editor's place, and where its block was as it opened. Both are kept
 * until it closes: an editor mustn't jump while someone is in it.
 */
export function useEditorPlace(open: boolean, getBlock: () => Element | null) {
  const [opened, setOpened] = useState<Place & { block: DOMRect | null }>({
    block: null,
    side: "right",
  });
  const element = open && !opened.block ? getBlock() : null;
  if (element) {
    const block = element.getBoundingClientRect();
    const { innerHeight: height, innerWidth: width } = window;
    setOpened({ block, ...editorPlace(block, { height, width }) });
  } else if (!open && opened.block) {
    // The place stays while the editor fades out.
    setOpened({ ...opened, block: null });
  }
  return opened;
}
