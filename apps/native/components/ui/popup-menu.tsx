import check from "@expo/material-symbols/check.xml";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuPopup,
  Icon,
  SelectableDropdownMenuItem,
  Spacer,
  Text,
} from "@expo/ui/jetpack-compose";
import {
  height,
  padding,
  verticalScroll,
} from "@expo/ui/jetpack-compose/modifiers";
import { useSetAtom } from "jotai";
import type { ComponentProps } from "react";
import { Fragment, useEffect } from "react";
import { StyleSheet } from "react-native";
import { ComposeHost } from "@/components/ui/compose-host";
import { isMenuOpenAtom } from "@/components/ui/menu-open";
import { useColor } from "@/hooks/use-color";

export interface PopupMenuItem {
  /** The icon's, or the tick's that takes its place. */
  color?: string;
  destructive?: boolean;
  icon?: ComponentProps<typeof Icon>["source"];
  id: string;
  /** For a choice: whether it is the one chosen. */
  isOn?: boolean;
  run: () => void;
  title: string;
}

/** A menu taller than the screen scrolls. What scrolls is cut off at its edge, so its shadow has room there. */
export const MENU_MODIFIERS = [verticalScroll(), padding(0, 0, 0, 8)];

/** Compose's `MenuDefaults.GroupSpacing`. */
const GROUP_GAP = 2;

function PopupMenuRow({
  item,
  onClose,
  shape,
}: {
  item: PopupMenuItem;
  onClose: () => void;
  shape: { count: number; index: number };
}) {
  const red = useColor("destructive");
  const { color, icon, isOn, title } = item;
  function pick() {
    onClose();
    item.run();
  }
  if (isOn !== undefined) {
    return (
      <SelectableDropdownMenuItem onClick={pick} selected={isOn} shapes={shape}>
        <SelectableDropdownMenuItem.Text>
          <Text>{title}</Text>
        </SelectableDropdownMenuItem.Text>
        {icon ? (
          <SelectableDropdownMenuItem.LeadingIcon>
            <Icon source={icon} tint={color} />
          </SelectableDropdownMenuItem.LeadingIcon>
        ) : null}
        <SelectableDropdownMenuItem.SelectedLeadingIcon>
          <Icon source={check} tint={color} />
        </SelectableDropdownMenuItem.SelectedLeadingIcon>
      </SelectableDropdownMenuItem>
    );
  }
  const tint = item.destructive ? red : undefined;
  return (
    <DropdownMenuItem
      elementColors={{ leadingIconColor: tint, textColor: tint }}
      onClick={pick}
      shape={shape}
    >
      <DropdownMenuItem.Text>
        <Text>{title}</Text>
      </DropdownMenuItem.Text>
      {icon ? (
        <DropdownMenuItem.LeadingIcon>
          <Icon source={icon} tint={color} />
        </DropdownMenuItem.LeadingIcon>
      ) : null}
    </DropdownMenuItem>
  );
}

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
  const setIsMenuOpen = useSetAtom(isMenuOpenAtom);
  useEffect(() => {
    setIsMenuOpen(true);
    return () => setIsMenuOpen(false);
  }, [setIsMenuOpen]);
  const shown = groups.filter((items) => items.length > 0);
  return (
    <ComposeHost pointerEvents="none" style={StyleSheet.absoluteFill}>
      <DropdownMenuPopup
        expanded
        modifiers={MENU_MODIFIERS}
        onDismissRequest={onClose}
      >
        {shown.map((items, index) => (
          <Fragment key={items[0].id}>
            {index > 0 ? <Spacer modifiers={[height(GROUP_GAP)]} /> : null}
            <DropdownMenuGroup shapes={{ count: shown.length, index }}>
              {items.map((item, itemIndex) => (
                <PopupMenuRow
                  item={item}
                  key={item.id}
                  onClose={onClose}
                  shape={{ count: items.length, index: itemIndex }}
                />
              ))}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuPopup>
    </ComposeHost>
  );
}
