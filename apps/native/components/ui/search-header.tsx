import { Stack } from "expo-router/stack";
import { Search, X } from "lucide-react-native";
import { memo } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { useSearchField } from "@/components/ui/search-field";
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
  const { clear, field, hasText } = useSearchField({
    label,
    onBlur,
    onChangeText,
  });
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.View>
          <View
            className="flex-row items-center gap-1.5 pl-3"
            style={{ height: 44, width: width - BAR_ROOM_PT }}
          >
            <Icon as={Search} className="text-muted-foreground" size={17} />
            {field}
            {hasText ? (
              <Pressable
                accessibilityLabel="Clear text"
                accessibilityRole="button"
                className="h-full justify-center pr-2.5 pl-1 active:opacity-60"
                onPress={clear}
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
