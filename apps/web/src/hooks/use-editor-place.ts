import { useCallback, useState } from "react";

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

/**
 * Where a picker goes when there's no room for it below its button or field:
 * beside the editor, if it can on the side away from the editor's block. Above
 * it would cover the title. In a window without that room it goes where it did.
 */
function besideEditor(picker: HTMLElement) {
  // A list's field has the focus.
  const button =
    document.querySelector(`[aria-controls="${picker.id}"]`) ??
    document.activeElement;
  const editor = button?.closest<HTMLElement>("[data-editor]");
  if (!(button && editor)) {
    return {};
  }
  const { bottom, left, right, top } = button.getBoundingClientRect();
  const edges = editor.getBoundingClientRect();
  const { offsetHeight: height, offsetWidth: width } = picker;
  const fitsLeft = edges.left - MARGINS >= width;
  const fitsRight = window.innerWidth - edges.right - MARGINS >= width;
  if (
    window.innerHeight - bottom - MARGINS >= height ||
    !(fitsLeft || fitsRight)
  ) {
    return {};
  }
  const goesLeft = fitsLeft && (editor.dataset.side === "left" || !fitsRight);
  return {
    align: "start",
    // Level with its button, or as much higher as it needs.
    alignOffset: Math.min(0, window.innerHeight - EDGE - height - top),
    side: goesLeft ? "left" : "right",
    sideOffset: 4 + (goesLeft ? left - edges.left : edges.right - right),
  } as const;
}

/**
 * A picker's `besideEditor`, found by an element in it as it opens, before
 * it's drawn. Kept until it's gone: it mustn't change sides as it grows.
 */
export function usePickerPlace() {
  const [place, setPlace] = useState<ReturnType<typeof besideEditor>>();
  const findPlace = useCallback((inside: HTMLElement | null) => {
    if (inside?.parentElement) {
      setPlace(besideEditor(inside.parentElement));
    }
    return () => setPlace(undefined);
  }, []);
  return { findPlace, place };
}
