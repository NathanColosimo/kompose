import type { ComponentProps } from "react";
import { Textarea } from "@/components/ui/textarea";
import { pasteOneLine, rowsOf } from "@/lib/one-line-field";
import { cn } from "@/lib/utils";

/** A title's field: as an input, but a long title wraps instead of being cut. */
export function TitleField({
  className,
  onValueChange,
  value,
  ...props
}: Omit<ComponentProps<"textarea">, "onChange" | "value"> & {
  onValueChange: (value: string) => void;
  value: string;
}) {
  return (
    <Textarea
      className={cn(
        "phone:min-h-11 phone:py-2.75 min-h-7 py-0.75 wrap-anywhere",
        className
      )}
      enterKeyHint="done"
      // Dropped text may still bring line breaks.
      onChange={(event) =>
        onValueChange(event.target.value.replaceAll("\n", " "))
      }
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
          // and it's on.
          event.currentTarget.form
            ?.querySelector<HTMLElement>('[type="submit"]')
            ?.click();
        }
      }}
      onPaste={pasteOneLine}
      rows={rowsOf(value, 44)}
      value={value}
      {...props}
    />
  );
}
