import { Stack } from "expo-router/stack";
import { Search, X } from "lucide-react-native";
import { memo, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import { Platform, Pressable, TextInput, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { useColor } from "@/hooks/use-color";
import { usePaneSize, useWorkspaceRole } from "@/lib/layout";
import { MAX_BAR_TEXT_SCALE, useWindowButtonsWidth } from "@/lib/stack-options";

/** Given less room beside the field, iOS folds it and Close into a ⋯ menu. */
const BAR_ROOM_PT = 120;
/** The clock and Wi-Fi in the bar's row of an iPhone Duo, open and upright. */
const DUO_CLOCK_PT = 128;
/** No other phone is this wide without the workspace. */
const DUO_MIN_WIDTH = 600;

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
  const isUprightDuo =
    useWorkspaceRole() === null &&
    Platform.OS === "ios" &&
    !Platform.isPad &&
    width > DUO_MIN_WIDTH;
  const fieldWidth =
    width -
    BAR_ROOM_PT -
    useWindowButtonsWidth() -
    (isUprightDuo ? DUO_CLOCK_PT : 0);
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");
  const input = useRef<TextInputInstance>(null);
  const [hasText, setHasText] = useState(false);
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View>
          <View
            className="flex-row items-center gap-1.5 pl-3"
            style={{ height: 44, width: fieldWidth }}
          >
            <Icon as={Search} className="text-muted-foreground" size={17} />
            <TextInput
              accessibilityLabel={label}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              className="h-full flex-1 pr-2 font-sans text-[17px]"
              maxFontSizeMultiplier={MAX_BAR_TEXT_SCALE}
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
          icon="xmark"
          onPress={onClose}
        />
      </Stack.Toolbar>
    </>
  );
});
