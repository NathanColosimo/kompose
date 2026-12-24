import { useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { TextInput } from "@/components/ui/text-input";
import { useColor } from "@/hooks/use-color";

/** The field of a `SearchHeader`, and what the ✕ beside it needs. */
export function useSearchField({
  label,
  onBlur,
  onChangeText,
}: {
  label: string;
  onBlur?: () => void;
  onChangeText: (text: string) => void;
}) {
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");
  const input = useRef<TextInputInstance>(null);
  const [hasText, setHasText] = useState(false);
  return {
    clear: () => {
      input.current?.clear();
      // Scrolling the results had put the keyboard away.
      input.current?.focus();
      setHasText(false);
      onChangeText("");
    },
    field: (
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        className="h-full flex-1 pr-2 font-sans text-[17px]"
        onBlur={onBlur}
        onChangeText={(text) => {
          setHasText(text !== "");
          onChangeText(text);
        }}
        placeholder={label}
        placeholderTextColor={placeholderColor}
        ref={input}
        returnKeyType="search"
        selectionColor={textColor}
        spellCheck={false}
        style={{ color: textColor }}
      />
    ),
    hasText,
  };
}
