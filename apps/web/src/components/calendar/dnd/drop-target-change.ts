import type { DragMoveEvent } from "@dnd-kit/core";
import { useDndContext, useDndMonitor } from "@dnd-kit/core";
import { useEffect, useRef } from "react";

/**
 * Repeats a drag's last move when what's under it changes. dnd-kit measures
 * the hours again after the all-day row grows or shrinks, but reports a move
 * only when the pointer or a scroll moves the item: an item held still would
 * show the time from before.
 */
export function RepeatDragMove({
  onDragMove,
}: {
  onDragMove: (event: DragMoveEvent) => void;
}) {
  const { collisions } = useDndContext();
  const lastMove = useRef<DragMoveEvent | null>(null);
  useDndMonitor({
    onDragMove: (event) => {
      lastMove.current = event;
    },
    onDragStart: () => {
      lastMove.current = null;
    },
  });
  useEffect(() => {
    if (lastMove.current) {
      onDragMove({ ...lastMove.current, collisions });
    }
  }, [collisions, onDragMove]);
  return null;
}
