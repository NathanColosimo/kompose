import { MenuView } from "@expo/ui/community/menu";
import type { ReactNode } from "react";

export interface MenuOption<TValue extends string> {
  color?: string;
  label: string;
  value: TValue;
}

export function ChoiceMenu<TValue extends string>({
  children,
  onChange,
  options,
  value,
}: {
  children: ReactNode;
  onChange: (value: TValue) => void;
  options: readonly MenuOption<TValue>[];
  value: TValue;
}) {
  return (
    <MenuView
      actions={options.map((option) => ({
        id: option.value,
        image: option.color ? "circle.fill" : undefined,
        imageColor: option.color,
        state: option.value === value ? "on" : "off",
        title: option.label,
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = options.find(
          (option) => option.value === nativeEvent.event
        );
        if (picked) {
          onChange(picked.value);
        }
      }}
    >
      {children}
    </MenuView>
  );
}
