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
      className={cn("min-h-7 py-0.75 wrap-anywhere", className)}
      enterKeyHint="done"
      // Dropped text may still bring line breaks.
      onChange={(event) =>
        onValueChange(event.target.value.replaceAll("\n", " "))
      }
      onKeyDown={(event) => {
        // The editor's own shortcut saves on Ctrl or Cmd+Enter.
        if (
          event.key === "Enter" &&
          !(event.nativeEvent.isComposing || event.ctrlKey || event.metaKey)
        ) {
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }
      }}
      onPaste={pasteOneLine}
      rows={rowsOf(value, 44)}
      value={value}
      {...props}
    />
  );
}
