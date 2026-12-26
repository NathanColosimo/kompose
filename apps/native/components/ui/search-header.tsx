import { Stack } from "expo-router/stack";
import { Search, X } from "lucide-react-native";
import { memo, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { Pressable, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { TextInput } from "@/components/ui/text-input";
import { useBack } from "@/hooks/use-back";
import { useColor } from "@/hooks/use-color";
import { BAR_ICONS } from "@/lib/bar-icons";
import { usePaneSize } from "@/lib/layout";

/** Given less room beside the field, iOS folds it and Close into a ⋯ menu. */
const BAR_ROOM_PT = 120;

/**
 * Render it in place of the tab's title and buttons. Its props never change,
 * so typing doesn't redraw the bar.
 *
 * Not iOS's search bar: its ✕ closes the field without telling the app. Not
 * the text field's own ✕ (`clearButtonMode`): VoiceOver read it twice.
 */
export const SearchHeader = memo(function SearchHeaderInner({
  label,
  onBlur,
  onChangeText,
  onClose,
}: {
  label: string;
  onBlur?: () => void;
  onChangeText: (text: string) => void;
  onClose: () => void;
}) {
  const { width } = usePaneSize();
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");
  const input = useRef<TextInputInstance>(null);
  const [hasText, setHasText] = useState(false);
  useBack(true, onClose);
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View>
          <View
            className="flex-row items-center gap-1.5 pl-3"
            style={{ height: 44, width: width - BAR_ROOM_PT }}
          >
            <Icon as={Search} className="text-muted-foreground" size={17} />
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
            {hasText ? (
              <Pressable
                accessibilityLabel="Clear text"
                accessibilityRole="button"
                className="h-full justify-center pr-2.5 pl-1 active:opacity-60"
                onPress={() => {
                  input.current?.clear();
                  setHasText(false);
                  onChangeText("");
                }}
              >
                <View className="bg-muted-foreground/40 size-[17px] items-center justify-center rounded-full">
                  <Icon
                    as={X}
                    className="text-background"
                    size={12}
                    strokeWidth={3}
                  />
                </View>
              </Pressable>
            ) : null}
          </View>
        </Stack.Toolbar.View>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Close search"
          icon={BAR_ICONS.close}
          onPress={onClose}
        />
      </Stack.Toolbar>
    </>
  );
});
