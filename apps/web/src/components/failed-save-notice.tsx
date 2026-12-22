import type { FailedSave } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";

/** A click leaves focus where it was, so typing carries on there. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** A save that failed, with the words it held, until it's dealt with. */
export function FailedSaveNotice({
  error,
  failed: { notes, title, tryAgain },
  onClose,
}: {
  error: Error;
  failed: FailedSave;
  onClose: () => void;
}) {
  const close = (event: MouseEvent<HTMLButtonElement>) => {
    // So a second Enter doesn't press it again while the notice fades.
    event.currentTarget.blur();
    onClose();
  };
  return (
    <div className="bg-popover text-popover-foreground flex w-full flex-col gap-3 rounded-lg border p-4 text-sm shadow-lg [-webkit-app-region:no-drag]">
      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto wrap-anywhere">
        <p className="font-medium">{title}</p>
        <p className="text-muted-foreground">{errorMessage(error)}</p>
        {notes ? <p className="whitespace-pre-wrap">{notes}</p> : null}
      </div>
      <div className="flex justify-end gap-2">
        <Button
          onClick={close}
          onMouseDown={keepFocus}
          size="sm"
          variant="ghost"
        >
          Discard
        </Button>
        <Button
          onClick={(event) => {
            close(event);
            tryAgain();
          }}
          onMouseDown={keepFocus}
          size="sm"
        >
          Try again
        </Button>
      </div>
    </div>
  );
}
