import circle from "@expo/material-symbols/circle.xml";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { PopupMenu } from "@/components/ui/popup-menu";
import type * as Ios from "./choice-menu";

export const ChoiceMenu: typeof Ios.ChoiceMenu = ({
  children,
  onChange,
  options,
  value,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <View className="shrink">
      {/* What it wraps says to TalkBack what it is. */}
      <Pressable accessible={false} onPress={() => setIsOpen(true)}>
        {children}
      </Pressable>
      {isOpen ? (
        <PopupMenu
          groups={[
            options.map((option) => ({
              color: option.color,
              icon: option.color ? circle : undefined,
              id: option.value,
              isOn: option.value === value,
              run: () => onChange(option.value),
              title: option.label,
            })),
          ]}
          onClose={() => setIsOpen(false)}
        />
      ) : null}
    </View>
  );
};
