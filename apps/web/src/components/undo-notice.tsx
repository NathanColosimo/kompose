import type { UndoNotice } from "@kompose/state/undo";
import type { MouseEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const NOTICE_MS = 6000;
/** "Undone: …" has no button, and no reason to read. */
const SHORT_NOTICE_MS = 3000;

/** A click leaves focus where it was. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

let shown: { id: number | string; notice: UndoNotice } | null = null;
let shows = 0;

/** What was just done, with Undo. The next one takes its place. */
export const undoNotice = {
  hide: (notice: UndoNotice) => {
    if (shown?.notice === notice) {
      toast.dismiss(shown.id);
      shown = null;
    }
  },
  show: (notice: UndoNotice) => {
    shows += 1;
    const forget = () => {
      if (shown?.notice === notice) {
        shown = null;
      }
    };
    // Behind a newer notice or a phone's sheet, one put in its place wouldn't
    // show.
    const front = document.querySelector(
      '[data-sonner-toast][data-front="true"]'
    );
    const isInFront =
      toast.getToasts().at(-1)?.id === shown?.id &&
      !(front && getComputedStyle(front).visibility === "hidden");
    if (shown && !isInFront) {
      toast.dismiss(shown.id);
    }
    const id = toast(notice.message, {
      action: notice.undo ? (
        <Button
          onClick={notice.undo}
          onMouseDown={keepFocus}
          size="sm"
          variant="outline"
        >
          Undo
        </Button>
      ) : null,
      classNames: { title: "line-clamp-3 font-medium text-balance" },
      description: notice.detail,
      // Sonner gives a notice its full time again only when that changes.
      duration:
        (notice.undo || notice.detail ? NOTICE_MS : SHORT_NOTICE_MS) +
        (shows % 2),
      id: isInFront ? shown?.id : undefined,
      onAutoClose: forget,
      onDismiss: forget,
    });
    shown = { id, notice };
  },
};
