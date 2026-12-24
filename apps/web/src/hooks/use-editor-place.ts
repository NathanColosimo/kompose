import { useState } from "react";

interface Place {
  /** The room above or below the block, for an editor to scroll in. */
  maxHeight?: number;
  /** The room beside the day or the block. */
  maxWidth?: number;
  side: "right" | "left" | "bottom" | "top";
  /** From the block, so past the rest of its day. */
  sideOffset?: number;
}

/** The new event form as it opens. */
const EDITOR = { height: 454, width: 420 };
/** The narrowest phone's editor, and one from its title down to its times. */
const SMALLEST_EDITOR = { height: 280, width: 340 };
/** Kept clear at the window's edge. */
const EDGE = 8;
/** To its block or day, as PopoverContent's own `sideOffset`. */
const GAP = 4;
const MARGINS = EDGE + GAP;
/** What's left of a block whose name can still be read. */
const NAME_WIDTH = 100;

/**
 * Where an editor goes, by the room there is: beside its block's day, else
 * beside the block, else below or above it. In the day view, on a phone and in
 * a low window there may be too little for any. Without a limit, Radix then
 * slides the editor over the block (`collisionStrategy="shift"`).
 */
export function editorPlace(
  block: Pick<DOMRect, "bottom" | "left" | "right" | "top">,
  view: { height: number; width: number },
  /** Left even where the editor gets narrower, to keep the right in view. */
  prefersLeft = false,
  /** Its column, to keep all of that day in view. */
  day: Pick<DOMRect, "left" | "right"> = block
): Place {
  // Day view's one day fills most of the window: there it's beside the block.
  const isOneOfSeveral = day.right - day.left < view.width / 2;
  for (const beside of isOneOfSeveral ? [day, block] : [block]) {
    const left = beside.left - MARGINS;
    const right = view.width - beside.right - MARGINS;
    if (Math.max(left, right) >= SMALLEST_EDITOR.width) {
      const goesLeft = prefersLeft && left >= SMALLEST_EDITOR.width;
      return !goesLeft && right >= Math.min(left, EDITOR.width)
        ? {
            maxWidth: right,
            side: "right",
            sideOffset: GAP + beside.right - block.right,
          }
        : {
            maxWidth: left,
            side: "left",
            sideOffset: GAP + block.left - beside.left,
          };
    }
  }
  const above = block.top - MARGINS;
  const below = view.height - block.bottom - MARGINS;
  const upright: Place =
    below >= Math.min(above, EDITOR.height)
      ? { maxHeight: below, side: "bottom" }
      : { maxHeight: above, side: "top" };
  const height = Math.max(above, below);
  if (height >= EDITOR.height) {
    return upright;
  }
  // Over the block's right end, if its name still shows.
  if (view.width - EDITOR.width - MARGINS - block.left >= NAME_WIDTH) {
    return { side: "right" };
  }
  return height >= SMALLEST_EDITOR.height ? upright : { side: "bottom" };
}

/** Also inside a window that got smaller since. */
const within = (room: number | undefined, size: "height" | "width") =>
  room && `min(${room}px, var(--radix-popover-content-available-${size}))`;

/**
 * An editor's place (`content`, for its PopoverContent), and where its block
 * was as it opened. Both are kept until it closes: an editor mustn't jump
 * while someone is in it.
 */
export function useEditorPlace(
  open: boolean,
  getBlock: () => Element | null,
  prefersLeft?: boolean
) {
  const [opened, setOpened] = useState<Place & { block: DOMRect | null }>({
    block: null,
    side: "right",
  });
  const element = open && !opened.block ? getBlock() : null;
  if (element) {
    const block = element.getBoundingClientRect();
    const { innerHeight: height, innerWidth: width } = window;
    setOpened({
      block,
      ...editorPlace(
        block,
        { height, width },
        prefersLeft,
        element.closest("[data-day-column]")?.getBoundingClientRect()
      ),
    });
  } else if (!open && opened.block) {
    // The place stays while the editor fades out.
    setOpened({ ...opened, block: null });
  }
  const { block, maxHeight, maxWidth, side, sideOffset } = opened;
  return {
    block,
    content: {
      align: "start",
      collisionPadding: EDGE,
      collisionStrategy: "shift",
      side,
      sideOffset,
      style: {
        maxHeight: within(maxHeight, "height"),
        maxWidth: within(maxWidth, "width"),
      },
    } as const,
  };
}
