import { useDraggable } from "@dnd-kit/core";
import { cn } from "@/lib/utils";
import { ownPresses } from "../dnd/helpers";
import type { DragData, DragDirection } from "../dnd/types";

/**
 * A block's edge, which drags its start or end. A mouse gets it on hover. A
 * finger gets it on the block it held last (`touched:`, which is focus), with
 * more to hold outside the block. Times are keyboard editable in the editor.
 */
export function ResizeGrip({
  blockId,
  data,
  onClick,
}: {
  blockId: string;
  data: Extract<DragData, { direction: DragDirection }>;
  /** Opens the block, if a click here doesn't reach what opens it. */
  onClick?: () => void;
}) {
  const { listeners, setNodeRef } = useDraggable({
    data,
    id: `${blockId}-resize-${data.direction}`,
  });
  return (
    // biome-ignore lint/a11y: the block itself opens by keyboard
    <div
      aria-hidden
      className={cn(
        // A third of it is past the edge (`aim` in day-column-slots.ts).
        "absolute inset-x-0 flex h-3 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100",
        "after:bg-foreground/45 after:h-1 after:w-6 after:rounded-full",
        "touched:touch-none touched:opacity-100 touched:before:absolute touched:before:inset-x-0 touched:before:h-7 touched:after:bg-foreground touched:after:h-1.5 touched:after:w-7",
        data.direction === "start"
          ? "touched:items-start -top-1 cursor-n-resize before:bottom-0"
          : "touched:items-end -bottom-1 cursor-s-resize before:top-0"
      )}
      onClick={onClick}
      ref={setNodeRef}
      // Not a hold (onTouchStart): near an edge that's still the block's.
      {...ownPresses(listeners && { onPointerDown: listeners.onPointerDown })}
    />
  );
}
