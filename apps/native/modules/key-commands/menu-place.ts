/** A rectangle in the menu view's points. */
export interface MenuSource {
  height: number;
  width: number;
  x: number;
  y: number;
}

/** A menu row's height, as iOS 26 draws it on an iPad, and its edges. */
const MENU_ROW_PT = 44;
const MENU_EDGES_PT = 16;
/** How wide iOS 26 draws a menu on an iPad (222 to 224 pt). */
const MENU_WIDTH_PT = 224;
/**
 * iOS opens a button's menu out of the button, over it; opening upward,
 * its bottom is this far below the button's.
 */
const MENU_OVERLAP_PT = 34;
/** Between the menu and what it is for, and the window's edge. */
const MENU_GAP_PT = 8;
/** Between a menu beside a view and the view. */
const MENU_BESIDE_GAP_PT = 12;
/** The window's top bar, which a menu above stays under. */
const MENU_TOP_PT = 60;

/** Where a view's menu opens: see `menuPlace`. */
export type MenuPlace =
  /** Centred on a strip this far from the view's left edge. */
  | { beside: number }
  /** Out of `from` (the whole view when undefined). */
  | { from: MenuSource | undefined };

/**
 * Where the menu of a view `width` by `height` at `x`, `top` in the window
 * opens. iOS centres a menu across the view it opens from, whatever part
 * of it the button takes, so a menu beside the view opens from a strip
 * there: to the right where it fits, else to the left. Where neither
 * fits, it opens over the view, as iOS opens it, except where it doesn't
 * fit below: from a strip above the view, iOS then opens it above, with
 * the view in sight. (Opened from a strip below, iOS 26 put the menu at
 * the same place whatever the strip's offset.)
 */
export function menuPlace({
  height,
  itemCount,
  top,
  width,
  window,
  x,
}: {
  height: number;
  itemCount: number;
  top: number;
  width: number;
  window: { height: number; width: number };
  x: number;
}): MenuPlace {
  const besideRoom = MENU_BESIDE_GAP_PT + MENU_WIDTH_PT + MENU_GAP_PT;
  if (x + width + besideRoom <= window.width) {
    return { beside: width + MENU_BESIDE_GAP_PT + MENU_WIDTH_PT / 2 };
  }
  if (x - besideRoom >= 0) {
    return { beside: -MENU_BESIDE_GAP_PT - MENU_WIDTH_PT / 2 };
  }
  const menuHeight = itemCount * MENU_ROW_PT + MENU_EDGES_PT;
  const fitsAbove = top - MENU_GAP_PT - menuHeight >= MENU_TOP_PT;
  const fitsBelow =
    top + height + MENU_GAP_PT + menuHeight + MENU_GAP_PT <= window.height;
  return {
    from:
      fitsAbove && !fitsBelow
        ? { height: 1, width, x: 0, y: -MENU_GAP_PT - MENU_OVERLAP_PT }
        : undefined,
  };
}
