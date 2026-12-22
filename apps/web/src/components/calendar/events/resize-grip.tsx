import { useDraggable } from "@dnd-kit/core";
import { useSetAtom } from "jotai";
import { cn } from "@/lib/utils";
import { ownPresses } from "../dnd/helpers";
import { heldAtom } from "../dnd/moving-item";
import type { DragData, DragDirection } from "../dnd/types";

/**
 * A block's edge, which drags its start or end. A mouse gets it on hover. A
 * finger gets it on the block it held last, and only there: no scroll can
 * start from it. Times are keyboard editable in the editor.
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
  const setHeld = useSetAtom(heldAtom);
  const { listeners, setNodeRef } = useDraggable({
    data,
    id: `${blockId}-resize-${data.direction}`,
  });
  const isStart = data.direction === "start";
  return (
    // biome-ignore lint/a11y: the block itself opens by keyboard
    <div
      aria-hidden
      className={cn(
        // A third of it is past the edge (`aim` in day-column-slots.ts).
        "absolute inset-x-0 flex h-3 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100",
        "after:bg-foreground/45 after:h-1 after:w-6 after:rounded-full",
        "group-data-held:after:bg-foreground group-data-held:touch-none group-data-held:opacity-100 group-data-held:after:h-1.5 group-data-held:after:w-7",
        isStart
          ? "-top-1 cursor-n-resize group-data-held:items-start"
          : "-bottom-1 cursor-s-resize group-data-held:items-end"
      )}
      onClick={onClick}
      ref={setNodeRef}
      // Not a hold (onTouchStart): near an edge that's still the block's.
      {...ownPresses(listeners && { onPointerDown: listeners.onPointerDown })}
    >
      {/* More for a finger to hold, past the edge. A tap here was meant for
        what's under it, so it puts the handles away. */}
      {/* biome-ignore lint/a11y: as above */}
      <span
        className={cn(
          "absolute inset-x-0 hidden h-5 group-data-held:block",
          isStart ? "bottom-2" : "top-2"
        )}
        onClick={(event) => {
          event.stopPropagation();
          setHeld(null);
        }}
      />
    </div>
  );
}
