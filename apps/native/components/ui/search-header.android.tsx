import { Stack } from "expo-router/stack";
import { ArrowLeft, X } from "lucide-react-native";
import { memo } from "react";
import { View } from "react-native";
import { BarButton } from "@/components/ui/bar-button";
import { useSearchField } from "@/components/ui/search-field";
import { useBack } from "@/hooks/use-back";
import { useBlurWithKeyboard } from "@/lib/keyboard";
import { usePaneSize } from "@/lib/layout";
import type * as Ios from "./search-header";

/** What the bar takes beside the field: its margins and the ✕. */
const BAR_ROOM_PT = 88;

/** As Android's own searches: an arrow closes it, and the one ✕ clears it. */
export const SearchHeader: typeof Ios.SearchHeader = memo(
  function SearchHeaderInner({ label, onBlur, onChangeText, onClose }) {
    const { width } = usePaneSize();
    const { clear, field, hasText } = useSearchField({
      label,
      onBlur,
      onChangeText,
    });
    useBack(true, onClose);
    useBlurWithKeyboard(true);
    return (
      <>
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.View>
            <View
              className="flex-row items-center"
              style={{ height: 48, width: width - BAR_ROOM_PT }}
            >
              <BarButton
                icon={ArrowLeft}
                label="Close search"
                onPress={onClose}
              />
              {field}
            </View>
          </Stack.Toolbar.View>
        </Stack.Toolbar>
        {/* Holds its place without text: once this side was empty, the bar
            stopped laying itself out, and the arrow stayed off its edge. */}
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.View>
            <View className="size-12">
              {hasText ? (
                <BarButton icon={X} label="Clear text" onPress={clear} />
              ) : null}
            </View>
          </Stack.Toolbar.View>
        </Stack.Toolbar>
      </>
    );
  }
);
