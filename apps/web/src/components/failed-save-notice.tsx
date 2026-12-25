import type { FailedSave } from "@kompose/state/config";
import { errorMessage } from "@kompose/state/errors";
import { useTasksQuery } from "@kompose/state/hooks/use-tasks";
import { ChevronDownIcon } from "lucide-react";
import type { MouseEvent } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Not beside a button that says it. */
const TRY_AGAIN = /(?: and|\.) try again\.$/iu;

/** A click leaves focus where it was, so typing carries on there. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * A save that failed, with the words it held. In the app's window it's one
 * row, which opens to show them.
 */
export function FailedSaveNotice({
  error,
  failed,
  isWhole,
  onClose,
  onShowAgain,
}: {
  error: Error;
  failed: FailedSave;
  /** Has room to show all of it, always. */
  isWhole: boolean;
  onClose: () => void;
  /**
   * It was opened or closed, or came in or out of sight. It `stays` while it's
   * open to be read, and while nobody can see it.
   */
  onShowAgain: (stays: boolean) => void;
}) {
  const [isOpen, setOpen] = useState(isWhole);
  const [isSent, setSent] = useState(false);
  const { data: isOther } = useTasksQuery({
    // The desktop command bar has no list, and a failed add needs none.
    enabled: failed.hasChanged !== undefined,
    select: (tasks) => failed.hasChanged?.(tasks) ?? false,
  });
  // Sent again, it changes the task itself, while the notice still fades.
  const hasChanged = isOther && !isSent;
  const close = (event: MouseEvent<HTMLButtonElement>) => {
    // So a second Enter doesn't press it again while the notice fades.
    event.currentTarget.blur();
    onClose();
  };
  const line = isOpen ? undefined : "truncate";
  return (
    <div
      className={cn(
        "flex items-center gap-1",
        isOpen && "flex-wrap justify-end gap-y-2 py-1"
      )}
    >
      <div
        // Only CSS knows that a phone's sheet or a newer notice hides it. The
        // transition tells, and shows or hides at once. Not on the outer
        // element: Sonner turns transitions off there for reduced motion. And
        // `!`, as a rule for all elements may do so too.
        className={cn(
          "min-w-0 flex-1 transition-[visibility] duration-1! ease-[step-start]",
          isOpen && "max-h-40 basis-full overflow-y-auto wrap-anywhere"
        )}
        onTransitionEnd={({ currentTarget }) => {
          if (hasChanged && !failed.holdsWords) {
            // Done by hand since, which had a notice of its own.
            onClose();
          } else {
            onShowAgain(
              isOpen || getComputedStyle(currentTarget).visibility === "hidden"
            );
          }
        }}
      >
        <p className={cn("font-medium", line)}>{failed.title}</p>
        <p className={cn("text-muted-foreground", line)}>
          {hasChanged
            ? `The task has changed since, so this can't be sent again.${failed.holdsWords ? " You can still copy it." : ""}`
            : errorMessage(error).replace(TRY_AGAIN, ".")}
        </p>
        {isOpen && failed.notes ? (
          <p className="mt-1 whitespace-pre-wrap">{failed.notes}</p>
        ) : null}
      </div>
      {isWhole ? null : (
        <Button
          aria-expanded={isOpen}
          aria-label="Show all"
          onClick={() => {
            setOpen(!isOpen);
            onShowAgain(!isOpen);
          }}
          onMouseDown={keepFocus}
          size="icon-sm"
          variant="ghost"
        >
          <ChevronDownIcon className={cn(isOpen && "rotate-180")} />
        </Button>
      )}
      {isOpen ? (
        <Button
          onClick={close}
          onMouseDown={keepFocus}
          size="sm"
          variant="ghost"
        >
          Discard
        </Button>
      ) : null}
      {hasChanged || failed.isRefused ? null : (
        <Button
          onClick={(event) => {
            close(event);
            // It can still be pressed while the notice fades.
            if (!isSent) {
              setSent(true);
              failed.tryAgain();
            }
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
