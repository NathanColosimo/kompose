import checkCircle from "@expo/material-symbols/check_circle.xml";
import checklist from "@expo/material-symbols/checklist.xml";
import trash from "@expo/material-symbols/delete.xml";
import inbox from "@expo/material-symbols/inbox.xml";
import sun from "@expo/material-symbols/sunny.xml";
import undo from "@expo/material-symbols/undo.xml";
import sunrise from "@expo/material-symbols/wb_twilight.xml";
import { Link } from "expo-router";
import { useState } from "react";
import { Keyboard } from "react-native";
import type { RowAction } from "@/components/tasks/task-row";
import { PopupMenu } from "@/components/ui/popup-menu";
import { impactHaptic } from "@/lib/haptics";
import type * as Ios from "./row-link";

/** Android's icon for each of the menu's SF Symbols. */
const ICONS: Record<RowAction["icon"], number> = {
  "arrow.uturn.backward.circle": undo,
  "checkmark.circle": checkCircle,
  checklist,
  "sun.max": sun,
  sunrise,
  trash,
  tray: inbox,
};

const popupItem = (item: RowAction) => ({ ...item, icon: ICONS[item.icon] });

export const RowLink: typeof Ios.RowLink = ({
  children,
  id,
  menu,
  onPress,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  function open() {
    impactHaptic("Medium");
    setIsOpen(true);
  }
  return (
    <>
      <Link
        // TalkBack says a hold opens it.
        accessibilityActions={[{ label: "Show actions", name: "longpress" }]}
        asChild
        href={`/task/${id}`}
        onAccessibilityAction={open}
        onLongPress={open}
        onPress={() => {
          // A search's keyboard would stay over the page until it has come in.
          Keyboard.dismiss();
          onPress();
        }}
      >
        {children}
      </Link>
      {menu && isOpen ? (
        <PopupMenu
          groups={[
            [popupItem(menu.done)],
            menu.days.map(popupItem),
            menu.rest.map(popupItem),
          ]}
          onClose={() => setIsOpen(false)}
        />
      ) : null}
    </>
  );
};
