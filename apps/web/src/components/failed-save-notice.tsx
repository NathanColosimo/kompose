import type { FailedSave } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/button";

/** A click leaves focus where it was, so typing carries on there. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** A save that failed, with the words it held, until it's dealt with. */
export function FailedSaveNotice({
  error,
  failed,
  onClose,
}: {
  error: Error;
  failed: FailedSave;
  onClose: () => void;
}) {
  const { data: hasChanged } = useTasksQuery({
    // The desktop command bar has no list, and a failed add needs none.
    enabled: failed.hasChanged !== undefined,
    select: (tasks) => failed.hasChanged?.(tasks) ?? false,
  });
  const close = (event: MouseEvent<HTMLButtonElement>) => {
    // So a second Enter doesn't press it again while the notice fades.
    event.currentTarget.blur();
    onClose();
  };
  return (
    <div className="bg-popover text-popover-foreground flex w-full flex-col gap-3 rounded-lg border p-4 text-sm shadow-lg [-webkit-app-region:no-drag]">
      {/* The popup has less room, and its buttons stay in sight. */}
      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto wrap-anywhere in-data-command-bar-surface:max-h-16">
        <p className="font-medium">{failed.title}</p>
        <p className="text-muted-foreground">
          {hasChanged
            ? "The task has changed since, so this can't be sent again. You can still copy it."
            : errorMessage(error)}
        </p>
        {failed.notes ? (
          <p className="whitespace-pre-wrap">{failed.notes}</p>
        ) : null}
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
        {hasChanged ? null : (
          <Button
            onClick={(event) => {
              close(event);
              failed.tryAgain();
            }}
            onMouseDown={keepFocus}
            size="sm"
          >
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
