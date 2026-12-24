import type { KeyboardEvent } from "react";
import { flushSync } from "react-dom";

/**
 * An arrow key on the handle of a row moves the row, and the handle keeps the
 * focus, for the next press.
 */
export function moveByArrow(
  event: KeyboardEvent<HTMLButtonElement>,
  onMove: (by: -1 | 1) => void
) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key] as -1 | 1 | undefined;
  if (!by) {
    return;
  }
  event.preventDefault();
  const handle = event.currentTarget;
  onMove(by);
  // Moving its row can take the handle out of the document and back, which
  // drops its focus. Subtasks are in their new order only a microtask later.
  queueMicrotask(() => {
    flushSync(() => undefined);
    handle.focus();
  });
}
