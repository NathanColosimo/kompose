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
  // Not a hold (onTouchStart): near an edge that's still the block's.
  const press = ownPresses(
    listeners && { onPointerDown: listeners.onPointerDown }
  );
  const isStart = data.direction === "start";
  return (
    // biome-ignore lint/a11y: the block itself opens by keyboard
    <div
      aria-hidden
      className={cn(
        // A third of it is past the edge (`aim` in day-column-slots.ts). A mouse
        // doesn't get that third: it can lie on the block next to this one,
        // whose own edge you'd miss there.
        "absolute inset-x-0 flex h-3 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100",
        "after:bg-foreground/45 after:h-1 after:w-6 after:rounded-full",
        "group-data-held:after:bg-foreground group-data-held:opacity-100 group-data-held:after:h-1.5 group-data-held:after:w-7",
        isStart
          ? "-top-1 cursor-n-resize not-group-data-held:[clip-path:inset(0.25rem_0_0)] group-data-held:items-start"
          : "-bottom-1 cursor-s-resize not-group-data-held:[clip-path:inset(0_0_0.25rem)] group-data-held:items-end"
      )}
      onClick={onClick}
      ref={setNodeRef}
      {...press}
    >
      {/* A finger's handle: past the edge, so a short block can still be
        held. No bigger, so the next block's sides and the middle of a half
        hour can be tapped. A tap here was meant for that block: it puts the
        handles away. */}
      {/* biome-ignore lint/a11y: as above */}
      <span
        className={cn(
          "absolute left-1/2 hidden h-4.5 w-11 max-w-3/5 -translate-x-1/2 touch-none group-data-held:block",
          isStart ? "bottom-2" : "top-2"
        )}
        onClick={(event) => {
          event.stopPropagation();
          setHeld(null);
        }}
        {...press}
      />
    </div>
  );
}
