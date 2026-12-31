import { useTags } from "@kompose/state/hooks/use-tags";
import { useAtomValue, useSetAtom } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import Inbox from "lucide-react-native/icons/inbox";
import type { ReactNode } from "react";
import { startTransition, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TagGlyph } from "@/components/tags/tag-glyph";
import type { BaseList } from "@/components/tasks/picked-list";
import {
  BASE_LISTS,
  LIST_NAMES,
  pickedListAtom,
  pressedListAtom,
  selectedList,
  showListAtom,
  taskSearchAtom,
} from "@/components/tasks/picked-list";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { HOVER } from "@/lib/layout";
import { cn } from "@/lib/utils";

export const RAIL_WIDTH = 52;
/** A rail item's size, and its label's height. */
const ITEM_PT = 40;
const LABEL_PT = 28;
const LABEL_MAX_PT = 260;
/** Lifts the label off the list it sits over. */
const LABEL_SHADOW = "0 2px 8px rgba(0, 0, 0, 0.14)";

const LIST_ICONS: Record<BaseList, LucideIcon> = {
  inbox: Inbox,
  today: CalendarClock,
  upcoming: CalendarDays,
};

/**
 * The lists down the sidebar's left edge, as on the web, in place of the
 * phone's chips. An icon's name shows under the pointer or while it is
 * held. While a search's results show none is picked; picking one ends it.
 */
export function ListRail() {
  const picked = useAtomValue(pickedListAtom);
  const search = useAtomValue(taskSearchAtom);
  const showList = useSetAtom(showListAtom);
  const tags = useTags().tagsQuery.data ?? [];
  // Below an iPad window's own buttons, which are over the rail's top.
  const insets = useSafeAreaInsets({ cornerAdaptation: "vertical" });
  const list = search?.trim() ? null : selectedList(picked, tags).id;
  // Each item's top in the rail's content, and how far it has scrolled.
  const tops = useRef(new Map<string, number>());
  const scrolled = useRef(0);
  const [label, setLabel] = useState<{ name: string; top: number } | null>(
    null
  );
  const item = (id: string, name: string) => ({
    active: list === id,
    id,
    name,
    onLabel: (shown: boolean) =>
      setLabel(
        shown
          ? {
              name,
              top:
                (tops.current.get(id) ?? 0) -
                scrolled.current +
                (ITEM_PT - LABEL_PT) / 2,
            }
          : null
      ),
    onLayout: (top: number) => tops.current.set(id, top),
    onPress: () => showList(id),
  });
  // Drawn above the list beside it, so a label can reach over its edge.
  return (
    <View className="z-10" style={{ width: RAIL_WIDTH }}>
      <ScrollView
        // iOS has no tablist trait; "tabbar" makes VoiceOver say "tab, 1 of 3".
        accessibilityRole="tabbar"
        className="border-border border-r"
        contentContainerClassName="items-center gap-1 pb-4"
        contentContainerStyle={{ paddingTop: insets.top + 6 }}
        onScroll={(event) => {
          scrolled.current = event.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={64}
        showsVerticalScrollIndicator={false}
      >
        {BASE_LISTS.map((id) => (
          <RailItem {...item(id, LIST_NAMES[id])} key={id}>
            <Icon
              as={LIST_ICONS[id]}
              className={
                list === id ? "text-foreground" : "text-muted-foreground"
              }
              size={20}
            />
          </RailItem>
        ))}
        {tags.length > 0 ? <View className="bg-border my-2 h-px w-6" /> : null}
        {tags.map((tag) => (
          <RailItem {...item(tag.id, tag.name)} key={tag.id}>
            <TagGlyph size={20} tag={tag} />
          </RailItem>
        ))}
      </ScrollView>
      {label ? (
        // As wide as a name may be, past the rail's edge; the label fits
        // its name within it.
        <View
          className="absolute items-start"
          pointerEvents="none"
          style={{ left: RAIL_WIDTH - 4, top: label.top, width: LABEL_MAX_PT }}
        >
          <View
            className="bg-popover border-border justify-center rounded-lg border px-2.5"
            style={{ boxShadow: LABEL_SHADOW, height: LABEL_PT }}
          >
            <Text
              className="text-popover-foreground text-[13px]"
              numberOfLines={1}
            >
              {label.name}
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The open list stands out as a raised card, in light and dark alike: a
 * tag's tinted glyph doesn't show it.
 */
function RailItem({
  active,
  children,
  id,
  name,
  onLabel,
  onLayout,
  onPress,
}: {
  active: boolean;
  children: ReactNode;
  id: string;
  name: string;
  onLabel: (shown: boolean) => void;
  onLayout: (top: number) => void;
  onPress: () => void;
}) {
  const setPressed = useSetAtom(pressedListAtom);
  return (
    <Pressable
      accessibilityLabel={name}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      className={cn(
        "items-center justify-center rounded-xl border active:opacity-60",
        // On the dark sidebar a card's fill barely shows; its accent does.
        active
          ? "bg-card dark:bg-sidebar-accent border-border"
          : "border-transparent"
      )}
      onHoverIn={() => onLabel(true)}
      onHoverOut={() => onLabel(false)}
      onLayout={(event) => onLayout(event.nativeEvent.layout.y)}
      // Held, it shows its name; let go, it is gone, and the list stays.
      onLongPress={() => onLabel(true)}
      onPress={onPress}
      onPressIn={() => startTransition(() => setPressed(id))}
      onPressOut={() => {
        onLabel(false);
        setPressed(null);
      }}
      style={[HOVER, { height: ITEM_PT, width: ITEM_PT }]}
    >
      {children}
    </Pressable>
  );
}
