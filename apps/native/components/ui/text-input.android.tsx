import type { ComponentProps } from "react";
import { TextInput as NativeTextInput } from "react-native";

/**
 * Android marks the selected words with `selectionColor` as it is, where iOS
 * thins it: words on their own color can't be read. Left out, it's teal.
 */
export function TextInput(props: ComponentProps<typeof NativeTextInput>) {
  return (
    <NativeTextInput
      {...props}
      cursorColorClassName="accent-foreground"
      selectionColor={undefined}
      selectionColorClassName="accent-foreground/20"
      selectionHandleColorClassName="accent-foreground"
    />
  );
}
