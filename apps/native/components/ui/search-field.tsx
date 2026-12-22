import type { Ref } from "react";
import type { TextInputInstance } from "react-native";
import { TextInput } from "@/components/ui/text-input";
import { useColor } from "@/hooks/use-color";

/** The field of a `SearchHeader`. */
export function SearchField({
  label,
  onBlur,
  onChangeText,
  ref,
}: {
  label: string;
  onBlur?: () => void;
  onChangeText: (text: string) => void;
  ref: Ref<TextInputInstance>;
}) {
  const textColor = useColor("text");
  return (
    <TextInput
      accessibilityLabel={label}
      autoCapitalize="none"
      autoCorrect={false}
      autoFocus
      className="h-full flex-1 pr-2 font-sans text-[17px]"
      onBlur={onBlur}
      onChangeText={onChangeText}
      placeholder={label}
      placeholderTextColor={useColor("textMuted")}
      ref={ref}
      returnKeyType="search"
      selectionColor={textColor}
      spellCheck={false}
      style={{ color: textColor }}
    />
  );
}
