import { useSettled } from "@kompose/state/hooks/use-settled";
import { Stack } from "expo-router/stack";
import type { PrimitiveAtom } from "jotai";
import { useSetAtom, useStore } from "jotai";
import Search from "lucide-react-native/icons/search";
import X from "lucide-react-native/icons/x";
import { memo, useRef, useState } from "react";
import type { TextInputInstance } from "react-native";
import {
  Dimensions,
  Platform,
  Pressable,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Icon } from "@/components/ui/icon";
import { useBack } from "@/hooks/use-back";
import { useColor } from "@/hooks/use-color";
import { BAR_ICONS } from "@/lib/bar-icons";
import { usePaneSize, useWorkspaceRole } from "@/lib/layout";
import { MAX_BAR_TEXT_SCALE, useWindowButtonsWidth } from "@/lib/stack-options";

/** Given less room beside the field, iOS folds it and Close into a ⋯ menu. */
const BAR_ROOM_PT = 120;
/** The clock and Wi-Fi in the bar's row of an iPhone Duo, open and upright. */
const DUO_CLOCK_PT = 128;
/** No other phone is this wide without the workspace. */
const DUO_MIN_WIDTH = 600;

/** By this long after the window's size last changed, the bar has it too. */
const BAR_SETTLES_MS = 600;

let resizedAt = Number.NEGATIVE_INFINITY;
Dimensions.addEventListener("change", () => {
  resizedAt = performance.now();
});

interface SearchHeaderProps {
  /** A field left empty closes as the keyboard goes. */
  closesEmpty?: boolean;
  label: string;
  /** The search's text while it is open; null while it is closed. */
  textAtom: PrimitiveAtom<string | null>;
}

/**
 * Render it in place of the tab's title and buttons. Its props never change,
 * so typing doesn't redraw the bar.
 *
 * Not iOS's search bar: its ✕ closes the field without telling the app. Not
 * the text field's own ✕ (`clearButtonMode`): VoiceOver read it twice.
 *
 * iOS folds a field wider than its bar into a ⋯ menu for good, and the bar
 * gets a new size a while after the window. So a resize ends with a new field.
 */
export const SearchHeader = memo(function SearchHeaderInner(
  props: SearchHeaderProps
) {
  const { width } = useWindowDimensions();
  const [isDrawnInResize] = useState(
    () => performance.now() - resizedAt < BAR_SETTLES_MS
  );
  const settledWidth = useSettled(
    width,
    BAR_SETTLES_MS,
    isDrawnInResize ? 0 : width
  );
  if (width !== settledWidth) {
    // Not nothing: iOS put a field added to a closed iPhone Duo's empty bar
    // into the menu too.
    return (
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View hidesSharedBackground>
          <View className="h-11 w-px" />
        </Stack.Toolbar.View>
      </Stack.Toolbar>
    );
  }
  return <SearchField {...props} />;
});

function SearchField({ closesEmpty, label, textAtom }: SearchHeaderProps) {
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
  const selectionColor = useColor("selection");
  const placeholderColor = useColor("textMuted");
  const input = useRef<TextInputInstance>(null);
  const store = useStore();
  const setText = useSetAtom(textAtom);
  const [first] = useState(() => store.get(textAtom) ?? "");
  const [hasText, setHasText] = useState(first !== "");
  useBack(true, () => setText(null));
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
              // Just opened, it has no text.
              autoFocus={first === ""}
              className="h-full flex-1 pr-2 font-sans text-[17px]"
              defaultValue={first}
              maxFontSizeMultiplier={MAX_BAR_TEXT_SCALE}
              onBlur={() => {
                if (closesEmpty) {
                  setText((text) => (text === "" ? null : text));
                }
              }}
              onChangeText={(text) => {
                setHasText(text !== "");
                setText(text);
              }}
              placeholder={label}
              placeholderTextColor={placeholderColor}
              ref={input}
              returnKeyType="search"
              selectionColor={selectionColor}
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
                  setText("");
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
          onPress={() => setText(null)}
        />
      </Stack.Toolbar>
    </>
  );
}
