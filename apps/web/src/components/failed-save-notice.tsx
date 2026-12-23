import type { FailedSave } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { ChevronDownIcon } from "lucide-react";
import type { MouseEvent } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A click leaves focus where it was, so typing carries on there. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * A save that failed, with the words it held, until it's dealt with. In the
 * app's window it's one row, which opens to show them.
 */
export function FailedSaveNotice({
  error,
  failed,
  isWhole,
  onClose,
}: {
  error: Error;
  failed: FailedSave;
  /** Has room to show all of it, always. */
  isWhole: boolean;
  onClose: () => void;
}) {
  const [isOpen, setOpen] = useState(isWhole);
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
  const line = isOpen ? undefined : "truncate";
  return (
    <div
      className={cn(
        "bg-popover text-popover-foreground phone:min-h-12 flex min-h-9 w-full min-w-0 items-center gap-1 rounded-md border py-0.5 pr-1 pl-3 text-xs leading-4 shadow-lg [-webkit-app-region:no-drag]",
        isOpen && "flex-wrap justify-end gap-y-2 pb-1",
        isWhole && "rounded-lg p-4 text-sm"
      )}
    >
      <div
        className={cn(
          "min-w-0 flex-1",
          isOpen && "max-h-40 basis-full overflow-y-auto pt-1.5 wrap-anywhere"
        )}
      >
        <p className={cn("font-medium", line)}>{failed.title}</p>
        <p className={cn("text-muted-foreground", line)}>
          {hasChanged
            ? "The task has changed since, so this can't be sent again. You can still copy it."
            : errorMessage(error)}
        </p>
        {isOpen && failed.notes ? (
          <p className="mt-1 whitespace-pre-wrap">{failed.notes}</p>
        ) : null}
      </div>
      {isWhole ? null : (
        <Button
          aria-expanded={isOpen}
          aria-label="Show all"
          onClick={() => setOpen(!isOpen)}
          onMouseDown={keepFocus}
          size="icon-sm"
          variant="ghost"
        >
          <ChevronDownIcon className={cn(isOpen && "rotate-180")} />
        </Button>
      )}
      <Button onClick={close} onMouseDown={keepFocus} size="sm" variant="ghost">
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
  );
}
