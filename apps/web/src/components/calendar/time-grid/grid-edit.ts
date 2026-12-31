import { useDndMonitor } from "@dnd-kit/core";
import { createContext, useContext } from "react";
import { useMountEffect } from "@/hooks/use-mount-effect";
import { draggedRange } from "../dnd/drop-handlers";
import type { DragData } from "../dnd/types";

/** An editor lives under its block or its overflow row. Moving between
 * them on resize or when more events load would discard the draft. */
export const GridEditContext = createContext<(() => () => void) | null>(null);

/** `close` runs when a drag moves an item, unless edits would be lost. */
export function useKeepGridLayout(close: () => void, hasEdits = false) {
  const pin = useContext(GridEditContext);
  useMountEffect(() => pin?.());
  useDndMonitor({
    // In the kept layout, a dropped block would go back to where it was. A
    // slip that moves nothing leaves the editor and its words.
    onDragMove: (event) => {
      const from = event.active.data.current as DragData;
      const range = draggedRange(event);
      const moved = range
        ? !(from.start?.equals(range.start) && from.end?.equals(range.end))
        : event.collisions?.length;
      if (pin && moved && !hasEdits) {
        close();
      }
    },
  });
}
