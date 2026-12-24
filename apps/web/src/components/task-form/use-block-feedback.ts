import type { Task } from "@kompose/api/routers/task/contract";
import type { MouseEvent } from "react";
import { useCallback, useLayoutEffect, useRef } from "react";

const INDICATOR = '[data-slot="progress-indicator"]';
const ITEMS = "li, [data-worked-icon]";

/** The list is keyed by block ID. Only a new row or result has a new node
 * after a click, even when a block changes position or the list refreshes. */
export function useBlockFeedback(blocks: Task["blocks"]) {
  const before = useRef<{
    root: HTMLElement;
    items: Set<Element>;
    transform: string;
  } | null>(null);

  useLayoutEffect(() => {
    const previous = before.current;
    before.current = null;
    if (!(previous && blocks.length)) {
      return;
    }
    const { root, items, transform } = previous;
    for (const item of root.querySelectorAll(ITEMS)) {
      if (items.has(item)) {
        continue;
      }
      if (item.matches("li")) {
        item.animate(
          { backgroundColor: ["var(--accent)", "transparent"] },
          {
            duration: 250,
            easing: "ease",
          }
        );
      } else {
        item.animate(
          { opacity: [0, 1], transform: ["scale(0.95)", "scale(1)"] },
          {
            duration: 160,
            easing: "cubic-bezier(0.23, 1, 0.32, 1)",
          }
        );
      }
    }
    const indicator = root.querySelector<HTMLElement>(INDICATOR);
    if (indicator && indicator.style.transform !== transform) {
      indicator.animate(
        [{ transform }, { transform: indicator.style.transform }],
        {
          duration: 200,
          easing: "cubic-bezier(0.77, 0, 0.175, 1)",
        }
      );
    }
  }, [blocks]);

  const pointer = useRef<HTMLElement | null>(null);
  const beforeWrite = useCallback(() => {
    const root = pointer.current;
    if (
      !root ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    before.current = {
      root,
      items: new Set(root.querySelectorAll(ITEMS)),
      transform:
        root.querySelector<HTMLElement>(INDICATOR)?.style.transform ??
        "translateX(-100%)",
    };
  }, []);

  return {
    beforeWrite,
    events: {
      onClickCapture(event: MouseEvent<HTMLElement>) {
        pointer.current = event.detail ? event.currentTarget : null;
      },
      onKeyDownCapture() {
        pointer.current = null;
      },
    },
  };
}
