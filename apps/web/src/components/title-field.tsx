import type { ComponentProps } from "react";
import { useId } from "react";
import { FIELD } from "@/components/editor-row";
import { pasteOneLine, rowsOf } from "@/lib/one-line-field";
import { cn } from "@/lib/utils";

export const TITLE = "phone:py-2 phone:text-xl! py-0 text-lg font-medium";

/**
 * A title's field: as an input, but a long title wraps instead of being cut.
 * Under a new one a line says what to type and what it's saved as.
 */
export function TitleField({
  note,
  onValueChange,
  value,
  ...props
}: Omit<ComponentProps<"textarea">, "onChange" | "value"> & {
  /** Empty keeps its line, and undefined has none. */
  note?: string | null;
  onValueChange: (value: string) => void;
  value: string;
}) {
  const noteId = useId();
  return (
    <>
      <textarea
        aria-describedby={note === undefined ? undefined : noteId}
        className={cn(FIELD, TITLE)}
        enterKeyHint="done"
        onChange={(event) => {
          // Dropped text may still bring line breaks.
          const title = event.target.value.replaceAll("\n", " ");
          // To `required`, spaces are a title.
          onValueChange(title.trim() ? title : "");
        }}
        // Its cursor starts before the text, where Tab would then type.
        onFocus={({ currentTarget: field }) => {
          if (field.selectionEnd === 0) {
            field.setSelectionRange(field.value.length, field.value.length);
          }
        }}
        onKeyDown={(event) => {
          // The editor's own shortcut saves on Ctrl or Cmd+Enter.
          if (
            event.key === "Enter" &&
            !(
              event.nativeEvent.isComposing ||
              // Safari has ended the composition by the Enter that accepts it.
              event.keyCode === 229 ||
              event.ctrlKey ||
              event.metaKey
            )
          ) {
            event.preventDefault();
            // As in an input: what the form's own button does, if it has one
            // and it's on. Not while the key is still held from a chip it took
            // off.
            if (!event.repeat) {
              event.currentTarget.form
                ?.querySelector<HTMLElement>('[type="submit"]')
                ?.click();
            }
          }
        }}
        onPaste={pasteOneLine}
        rows={rowsOf(value, 32)}
        value={value}
        {...props}
      />
      {note === undefined ? null : (
        <p
          className="text-muted-foreground h-5 truncate px-1.5 pt-0.5 text-xs"
          id={noteId}
          title={note ?? undefined}
        >
          {note}
        </p>
      )}
    </>
  );
}
