import { Stack } from "expo-router/stack";
import { ArrowLeft, X } from "lucide-react-native";
import { memo } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { useSearchField } from "@/components/ui/search-field";
import { useBack } from "@/hooks/use-back";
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
    return (
      <>
        <Stack.Toolbar placement="left">
          <Stack.Toolbar.View>
            <View
              className="flex-row items-center"
              style={{ height: 48, width: width - BAR_ROOM_PT }}
            >
              <Pressable
                accessibilityLabel="Close search"
                accessibilityRole="button"
                className="size-12 items-center justify-center active:opacity-60"
                onPress={onClose}
              >
                <Icon as={ArrowLeft} size={22} />
              </Pressable>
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
                <Pressable
                  accessibilityLabel="Clear text"
                  accessibilityRole="button"
                  className="size-12 items-center justify-center active:opacity-60"
                  onPress={clear}
                >
                  <Icon as={X} size={22} />
                </Pressable>
              ) : null}
            </View>
          </Stack.Toolbar.View>
        </Stack.Toolbar>
      </>
    );
  }
);
