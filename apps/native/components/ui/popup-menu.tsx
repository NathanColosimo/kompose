import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuPopup,
  Host,
  Icon,
  Spacer,
  Text,
} from "@expo/ui/jetpack-compose";
import { height } from "@expo/ui/jetpack-compose/modifiers";
import { Fragment } from "react";
import type { ImageSourcePropType } from "react-native";
import { StyleSheet } from "react-native";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";

export interface PopupMenuItem {
  destructive?: boolean;
  icon: ImageSourcePropType;
  id: string;
  run: () => void;
  title: string;
}

/** Compose's `MenuDefaults.GroupSpacing`. */
const GROUP_GAP = 2;

/**
 * Android's menu, beside the view it fills. It is drawn open: render it only
 * then, so a list's rows cost nothing for theirs. An empty group is left out.
 */
export function PopupMenu({
  groups,
  onClose,
}: {
  groups: PopupMenuItem[][];
  onClose: () => void;
}) {
  const { colorScheme } = useColorScheme();
  const red = useColor("red");
  const shown = groups.filter((items) => items.length > 0);
  return (
    <Host
      colorScheme={colorScheme}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      <DropdownMenuPopup expanded onDismissRequest={onClose}>
        {shown.map((items, index) => (
          <Fragment key={items[0].id}>
            {index > 0 ? <Spacer modifiers={[height(GROUP_GAP)]} /> : null}
            <DropdownMenuGroup shapes={{ count: shown.length, index }}>
              {items.map((item, itemIndex) => {
                const tint = item.destructive ? red : undefined;
                return (
                  <DropdownMenuItem
                    elementColors={{ leadingIconColor: tint, textColor: tint }}
                    key={item.id}
                    onClick={() => {
                      onClose();
                      item.run();
                    }}
                    shape={{ count: items.length, index: itemIndex }}
                  >
                    <DropdownMenuItem.LeadingIcon>
                      <Icon source={item.icon} />
                    </DropdownMenuItem.LeadingIcon>
                    <DropdownMenuItem.Text>
                      <Text>{item.title}</Text>
                    </DropdownMenuItem.Text>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuPopup>
    </Host>
  );
}
