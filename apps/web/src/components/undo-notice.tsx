import type { UndoNotice } from "@kompose/state/undo";
import type { MouseEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { undoInList } from "@/hooks/use-toggle-done";

const NOTICE_MS = 6000;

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
    const { undo } = notice;
    shows += 1;
    const forget = () => {
      if (shown?.notice === notice) {
        shown = null;
      }
    };
    const id = toast(notice.message, {
      action: undo ? (
        <Button
          className="ml-auto"
          onClick={() => undoInList(undo)}
          onMouseDown={keepFocus}
          size="sm"
          variant="outline"
        >
          Undo
        </Button>
      ) : null,
      description: notice.detail,
      // Sonner gives a notice its full time again only when that changes.
      duration: NOTICE_MS + (shows % 2),
      id: shown?.id,
      onAutoClose: forget,
      onDismiss: forget,
    });
    shown = { id, notice };
  },
};
