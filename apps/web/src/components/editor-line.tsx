import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * What an editor scrolls. Every word in it starts at one edge; icons, circles
 * and handles hang in the margin before it, so a line needs no layout of its own.
 */
export const EDITOR_BODY =
  "relative flex min-h-0 flex-col gap-2 scrollbar-gutter-stable overflow-y-auto py-4 pr-4 pl-11 text-sm";

/** In the margin before a line, level with its first row. */
export const HUNG =
  "text-muted-foreground absolute top-0 -left-7 flex h-7 w-4 items-center justify-center [&>svg]:size-4 [&>svg]:stroke-[1.75]";

/** A field that reads as text until it's pointed at or typed in. */
export const EDITOR_FIELD =
  "field-sizing-content hover:bg-muted/60 focus:bg-muted/60 placeholder:text-muted-foreground -mx-1.5 block w-[calc(100%+0.75rem)] min-w-0 resize-none rounded-md bg-transparent px-1.5 wrap-anywhere outline-none";

/** For a browser that can't size a field by its text (Safari 26.1, Firefox 151). */
export const rowsOf = (text: string) =>
  text
    .split("\n")
    .reduce((rows, line) => rows + (Math.ceil(line.length / 36) || 1), 0);

/** On an `EditorValue` at the end of a line, for what can be done there. */
export const EDITOR_ASIDE =
  "text-muted-foreground hover:text-foreground -mr-1 ml-auto";

export function EditorLine({
  children,
  className,
  icon,
  ...props
}: ComponentProps<"div"> & { icon?: ReactNode }) {
  return (
    <div
      className={cn("relative flex w-full flex-wrap items-center", className)}
      {...props}
    >
      {icon ? (
        <span aria-hidden className={HUNG}>
          {icon}
        </span>
      ) : null}
      {children}
    </div>
  );
}

/**
 * A value in a line, to press: text until it's pointed at. A space's worth of
 * padding, so that several read as one sentence.
 */
export function EditorValue({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      className={cn(
        "hover:bg-muted data-[state=open]:bg-muted focus-visible:ring-ring/60 -ml-1 min-h-7 max-w-[calc(100%+0.5rem)] cursor-pointer rounded-md px-1 text-left tabular-nums outline-none focus-visible:ring-2",
        className
      )}
      type="button"
      {...props}
    />
  );
}

/** "Show 3 done" or "Hide", at the end of a line that counts them. */
export function EditorFold({
  isOpen,
  onToggle,
  what,
}: {
  isOpen: boolean;
  onToggle: () => void;
  /** "3 done": what it shows. */
  what: string;
}) {
  return (
    <EditorValue
      aria-label={`${isOpen ? "Hide" : "Show"} ${what}`}
      className={EDITOR_ASIDE}
      onClick={({ currentTarget }) => {
        // What unfolds goes below. Near the window's bottom the editor would
        // rise to make room, and take this from under the pointer. Above its
        // row (on a phone) it can only grow upwards.
        const editor = currentTarget.closest<HTMLElement>("[data-editor]");
        if (editor && editor.dataset.side !== "top") {
          // At once: the popover's own duration would slide it there.
          editor.style.transition = "none";
          editor.style.maxHeight = `calc(100dvh - ${editor.getBoundingClientRect().top + 8}px)`;
        }
        onToggle();
      }}
    >
      {isOpen ? "Hide" : `Show ${what}`}
    </EditorValue>
  );
}

/** An editor's last row, which stays in view: Cancel, and the form's Save. */
export function EditorFooter({
  children,
  onCancel,
  onSave,
  saveDisabled,
  saveLabel,
}: {
  /** At the other end. */
  children?: ReactNode;
  onCancel: () => void;
  /** Outside a form, which saves on submit. */
  onSave?: () => void;
  saveDisabled?: boolean;
  /** "Add" for something new. Without it, there's nothing to save. */
  saveLabel?: string;
}) {
  return (
    // Wraps rather than clipping Save if the labels grow (larger text).
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-2.5">
      {children}
      <div className="ml-auto flex gap-2">
        <Button onClick={onCancel} type="button" variant="ghost">
          Cancel
        </Button>
        {saveLabel ? (
          <Button
            className="min-w-14"
            disabled={saveDisabled}
            onClick={onSave}
            type={onSave ? "button" : "submit"}
          >
            {saveLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
