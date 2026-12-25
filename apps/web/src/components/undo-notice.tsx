import type { UndoNotice } from "@kompose/state/undo";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { slideNextChange } from "@/lib/slide-rows";

const NOTICE_MS = 6000;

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
    // The change it tells of isn't drawn yet.
    slideNextChange();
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
          onClick={undo}
          // Focus stays where it was.
          onMouseDown={(event) => event.preventDefault()}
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
