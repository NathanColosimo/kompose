import { useState } from "react";

interface Place {
  /** The room above or below the block, for an editor to scroll in. */
  maxHeight?: number;
  /** The room beside the block. */
  maxWidth?: number;
  side: "right" | "left" | "bottom" | "top";
}

/** The new event form as it opens, at the browser's usual text size. */
const EDITOR = { height: 433, width: 400 };
/** The narrowest phone's editor, and one from its title down to its times. */
const SMALLEST_EDITOR = { height: 280, width: 340 };
/** Kept clear at the window's edge. */
const EDGE = 8;
/** That, and the gap to its block (PopoverContent's `sideOffset`). */
const MARGINS = EDGE + 4;
/** What's left of a block whose name can still be read. */
const NAME_WIDTH = 100;

/**
 * Where an editor goes, by the room around its block: beside it, else below
 * or above. In the day view, on a phone and in a low window there may be too
 * little for either. Without a limit, Radix then slides the editor over the
 * block (`collisionStrategy="shift"`).
 */
export function editorPlace(
  block: Pick<DOMRect, "bottom" | "left" | "right" | "top">,
  view: { height: number; width: number },
  /** How much larger than usual the browser's text is: editors grow with it. */
  textScale = 1
): Place {
  const editorHeight = EDITOR.height * textScale;
  const editorWidth = EDITOR.width * textScale;
  const left = block.left - MARGINS;
  const right = view.width - block.right - MARGINS;
  if (Math.max(left, right) >= SMALLEST_EDITOR.width * textScale) {
    return right >= Math.min(left, editorWidth)
      ? { maxWidth: right, side: "right" }
      : { maxWidth: left, side: "left" };
  }
  const above = block.top - MARGINS;
  const below = view.height - block.bottom - MARGINS;
  const upright: Place =
    below >= Math.min(above, editorHeight)
      ? { maxHeight: below, side: "bottom" }
      : { maxHeight: above, side: "top" };
  const height = Math.max(above, below);
  if (height >= editorHeight) {
    return upright;
  }
  // Over the block's right end, if its name still shows.
  if (view.width - editorWidth - MARGINS - block.left >= NAME_WIDTH) {
    return { side: "right" };
  }
  return height >= SMALLEST_EDITOR.height * textScale
    ? upright
    : { side: "bottom" };
}

/** Also inside a window that got smaller since. */
const within = (room: number | undefined, size: "height" | "width") =>
  room && `min(${room}px, var(--radix-popover-content-available-${size}))`;

/**
 * An editor's place (`content`, for its PopoverContent), and where its block
 * was as it opened. Both are kept until it closes: an editor mustn't jump
 * while someone is in it.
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
    const { fontSize } = getComputedStyle(document.documentElement);
    setOpened({
      block,
      ...editorPlace(
        block,
        { height, width },
        Number.parseFloat(fontSize) / 16
      ),
    });
  } else if (!open && opened.block) {
    // The place stays while the editor fades out.
    setOpened({ ...opened, block: null });
  }
  const { block, maxHeight, maxWidth, side } = opened;
  return {
    block,
    content: {
      align: "start",
      collisionPadding: EDGE,
      collisionStrategy: "shift",
      side,
      style: {
        maxHeight: within(maxHeight, "height"),
        maxWidth: within(maxWidth, "width"),
      },
    } as const,
  };
}
