import { oneLine } from "@kompose/state/checklist";
import type {
  ClipboardEvent,
  ComponentProps,
  KeyboardEvent,
  ReactNode,
} from "react";
import { useState } from "react";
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

/**
 * Pasted lines go in as one, typed as the browser would: a value changed on
 * its way in moves the cursor to the end and can't be undone.
 */
export function pasteOneLine(event: ClipboardEvent<HTMLTextAreaElement>) {
  const text = event.clipboardData.getData("text/plain");
  if (text.includes("\n")) {
    event.preventDefault();
    // oxlint-disable-next-line typescript/no-deprecated -- nothing else can be undone
    document.execCommand("insertText", false, oneLine(text));
  }
}

/** In a field of one line, however long: saves, as in an `input`. */
export function saveOnEnter(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Enter" || e.nativeEvent.isComposing) {
    return;
  }
  e.preventDefault();
  // With Cmd or Ctrl, the form's own key saves. On a suggestion it picks.
  if (
    !(
      e.metaKey ||
      e.ctrlKey ||
      e.currentTarget.getAttribute("aria-activedescendant")
    )
  ) {
    e.currentTarget.form?.requestSubmit();
  }
}

/** The keys go to the editor once the button pressed is gone. */
export const focusEditor = (button: HTMLElement) =>
  button.closest<HTMLElement>("[data-editor]")?.focus({ preventScroll: true });

export function EditorTitle({
  example,
  noteId,
  onChange,
  required,
  value,
}: {
  /** For something new, whose title is read for its time too. */
  example?: string;
  /** What says how it's saved then. */
  noteId?: string;
  onChange: (title: string) => void;
  required?: boolean;
  value: string;
}) {
  return (
    <textarea
      aria-describedby={noteId}
      aria-label="Title"
      className={cn(EDITOR_FIELD, "text-lg/6 font-medium")}
      onChange={(e) => onChange(oneLine(e.target.value))}
      onKeyDown={saveOnEnter}
      onPaste={pasteOneLine}
      placeholder={example ? `Try “${example}”` : "Title"}
      required={required}
      rows={rowsOf(value)}
      // It would underline "monday" and "8am", which are read as its time.
      spellCheck={example ? false : undefined}
      value={value}
    />
  );
}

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
        "hover:bg-muted data-[state=open]:bg-muted focus-visible:ring-ring/60 -ml-1 min-h-7 max-w-[calc(100%+0.5rem)] cursor-pointer rounded-md p-1 text-left tabular-nums outline-none focus-visible:ring-2",
        className
      )}
      type="button"
      {...props}
    />
  );
}

/**
 * For a value that has a line once it's set, and until then is a word after the
 * lines. While its box is open it stays where that was opened from.
 */
export function useLineOrWord(isSet: boolean) {
  const [hadLine, setHadLine] = useState<boolean | null>(null);
  const hasLine = hadLine ?? isSet;
  return {
    hasLine,
    isOpen: hadLine !== null,
    onOpenChange: (opens: boolean) => setHadLine(opens ? hasLine : null),
  };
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
  cancelLabel = "Cancel",
  children,
  onCancel,
  saveDisabled,
  saveLabel,
  saveVariant,
}: {
  cancelLabel?: string;
  /** At the other end. */
  children?: ReactNode;
  onCancel: () => void;
  saveDisabled?: boolean;
  /** "Add" for something new. Without it, there's nothing to save. */
  saveLabel?: string;
  /** "outline" when another button leads. */
  saveVariant?: ComponentProps<typeof Button>["variant"];
}) {
  return (
    // Wraps rather than clipping Save if the labels grow (larger text).
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-2.5">
      {children}
      <div className="ml-auto flex gap-2">
        <Button onClick={onCancel} type="button" variant="ghost">
          {cancelLabel}
        </Button>
        {saveLabel ? (
          <Button
            // As wide as "Saving…", so that Cancel stays where it is.
            className="min-w-16"
            disabled={saveDisabled}
            type="submit"
            variant={saveVariant}
          >
            {saveLabel}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
