import { oneLine } from "@kompose/state/checklist";
import type { ClipboardEvent } from "react";

// For a text area that holds one line of text, so that a long one wraps.

/** For a browser that can't size a field by its text (Safari 26.1, Firefox 151). */
export const rowsOf = (text: string, lettersPerRow: number) =>
  Math.ceil(text.length / lettersPerRow) || 1;

/**
 * Pasted lines go in as one, typed as the browser would: a value changed on
 * its way in moves the cursor to the end and can't be undone.
 */
export function pasteOneLine(event: ClipboardEvent<HTMLTextAreaElement>) {
  const text = event.clipboardData.getData("text/plain");
  if (text.includes("\n")) {
    event.preventDefault();
    document.execCommand("insertText", false, oneLine(text));
  }
}
