import { useNavigation } from "expo-router";
import { X } from "lucide-react-native";
import { useEffect } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import type * as Ios from "./sheet-bar";

/**
 * An Android sheet has no title bar, so this is drawn at its top. A tab's
 * sheet leaves the tab bar free, so opening another tab closes the sheet.
 */
export const SheetBar: typeof Ios.SheetBar = ({
  closeLabel,
  onClose,
  title,
}) => {
  const navigation = useNavigation();
  useEffect(
    () =>
      navigation.getParent()?.addListener("blur", () => navigation.goBack()),
    [navigation]
  );
  return (
    <View className="flex-row items-center gap-1 px-1 pt-3">
      <Pressable
        accessibilityLabel={closeLabel}
        accessibilityRole="button"
        className="size-12 items-center justify-center active:opacity-60"
        onPress={() => onClose()}
      >
        <Icon as={X} size={22} />
      </Pressable>
      <Text
        accessibilityRole="header"
        className="font-sans-semibold shrink text-[17px]"
        numberOfLines={1}
      >
        {title}
      </Text>
    </View>
  );
};
