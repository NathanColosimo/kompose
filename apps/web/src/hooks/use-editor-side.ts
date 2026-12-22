import { useSyncExternalStore } from "react";

/** The room an editor needs beside its block, about a phone's width. */
const EDITOR_ROOM = 340;

function onResize(notify: () => void) {
  window.addEventListener("resize", notify);
  return () => window.removeEventListener("resize", notify);
}

/**
 * The side of its block an open editor goes on. Radix flips "right" to the
 * left when there's more room there, but only slides a side placement up and
 * down, so with too little room on both sides the editor would run off the
 * window. "bottom" slides sideways, and flips above the block.
 */
export function useEditorSide(
  open: boolean,
  getBlock: () => Element | null
): "bottom" | "right" {
  return useSyncExternalStore(
    onResize,
    () => {
      const block = open && getBlock()?.getBoundingClientRect();
      return block &&
        Math.max(block.left, window.innerWidth - block.right) < EDITOR_ROOM
        ? "bottom"
        : "right";
    },
    () => "right"
  );
}
