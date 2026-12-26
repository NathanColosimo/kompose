import checkBox from "@expo/material-symbols/check_box.xml";
import checkBoxBlank from "@expo/material-symbols/check_box_outline_blank.xml";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuPopup,
  Host,
  Icon,
  Shape,
  Text,
} from "@expo/ui/jetpack-compose";
import { size, verticalScroll } from "@expo/ui/jetpack-compose/modifiers";
import { Children, createContext, use, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useColorScheme } from "@/lib/color-scheme-context";
import type * as Ios from "./more-menu";

const MARKS = {
  "checkmark.square.fill": checkBox,
  square: checkBoxBlank,
} as const;

/** A row's place in its menu, which rounds its corners, and how to close it. */
const RowContext = createContext({
  close: (): void => undefined,
  shape: { count: 1, index: 0 },
});

export const MoreRow: typeof Ios.MoreRow = ({
  color,
  systemImage = "circle.fill",
  onPress,
  time,
  title,
}) => {
  const { close, shape } = use(RowContext);
  return (
    <DropdownMenuItem
      onClick={() => {
        close();
        onPress();
      }}
      shape={shape}
    >
      <DropdownMenuItem.LeadingIcon>
        {systemImage === "circle.fill" ? (
          // Material's circle icon is a ring.
          <Shape.Circle color={color} modifiers={[size(20, 20)]} radius={0.8} />
        ) : (
          <Icon size={20} source={MARKS[systemImage]} tint={color} />
        )}
      </DropdownMenuItem.LeadingIcon>
      <DropdownMenuItem.Text>
        <Text>{title}</Text>
      </DropdownMenuItem.Text>
      <DropdownMenuItem.SupportingText>
        <Text>{time}</Text>
      </DropdownMenuItem.SupportingText>
    </DropdownMenuItem>
  );
};

/** A calendar has many badges, so a menu is built only as it opens. */
export const MoreMenu: typeof Ios.MoreMenu = ({
  badge,
  children,
  hint,
  label,
  style,
}) => {
  const { colorScheme } = useColorScheme();
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  const rows = Children.toArray(children);
  return (
    <View style={{ ...style, position: "absolute" }}>
      <Pressable
        accessibilityHint={hint}
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={() => setIsOpen(true)}
        style={StyleSheet.absoluteFill}
      >
        {badge}
      </Pressable>
      {isOpen ? (
        <Host
          colorScheme={colorScheme}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        >
          <DropdownMenuPopup
            expanded
            modifiers={[verticalScroll()]}
            onDismissRequest={close}
          >
            <DropdownMenuGroup shapes={{ count: 1, index: 0 }}>
              {rows.map((row, index) => (
                <RowContext
                  // biome-ignore lint/suspicious/noArrayIndexKey: the row has its own key.
                  key={index}
                  value={{ close, shape: { count: rows.length, index } }}
                >
                  {row}
                </RowContext>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuPopup>
        </Host>
      ) : null}
    </View>
  );
};
