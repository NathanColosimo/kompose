import {
  Button,
  Divider,
  Host,
  HStack,
  Menu,
  Text,
  Toggle,
} from "@expo/ui/swift-ui";
import {
  disabled,
  font,
  frame,
  menuOrder,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { Task } from "@kompose/api/routers/task/contract";
import { Stack } from "expo-router/stack";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Temporal } from "temporal-polyfill";
import { scheduleDays } from "@/components/tasks/schedule-days";
import { BottomFade } from "@/components/ui/bottom-fade";
import { useColor } from "@/hooks/use-color";
import { usePaneSize } from "@/lib/layout";

/** The bar's margin from each side of the screen, with the glass's own. */
const SIDE_MARGIN = 26;
const HEIGHT = 44;
const FONT_SIZE = 16;
/** The four words' at that size, and the room between them. */
const WORDS_WIDTH = 250;
/** iOS grows a bar's text this far with the text size. */
const MAX_GROWTH = 1.2;
// So that the room between the words is about the same: "Tag" is a third
// as long as "Complete".
const SHARES = { complete: 1.2, delete: 0.95, schedule: 1.15, tag: 0.7 };

/**
 * One toolbar item: iOS gives every labelled toolbar button its own glass.
 * A SwiftUI `Host`, because React Native recycles a `View`'s native view after
 * iOS has turned frame layout off on it. Render the bar after the list.
 */
export function SelectionBar({
  canComplete,
  onComplete,
  onDelete,
  onPickDate,
  onSchedule,
  onTag,
  tags,
  tasks,
  today,
}: {
  canComplete: boolean;
  onComplete: () => void;
  onDelete: () => void;
  onPickDate: () => void;
  /** Called with the day picked from the Schedule menu, or null for none. */
  onSchedule: (date: Temporal.PlainDate | null) => void;
  /** `isOnAll`: every selected task has the tag, so picking it takes it off. */
  onTag: (tagId: string, isOnAll: boolean) => void;
  tags: readonly { id: string; name: string }[];
  tasks: readonly Task[];
  today: Temporal.PlainDate;
}) {
  const hasTasks = tasks.length > 0;
  // A task with blocks is moved by them, on the calendar.
  const canSchedule =
    hasTasks && tasks.every((task) => task.blocks.length === 0);
  const { width } = usePaneSize();
  const { fontScale } = useWindowDimensions();
  const foreground = useColor("foreground");
  const destructive = useColor("destructive");
  const { bottom } = useSafeAreaInsets();
  const barWidth = width - 2 * SIDE_MARGIN;
  // An iPad's list has no room for longer words: they stay as they are.
  const growth = Math.min(Math.max(fontScale, 1), MAX_GROWTH);
  const shared = Object.values(SHARES).reduce((sum, share) => sum + share, 0);
  // On each label, so that its part of the bar takes the touch, not its word.
  const label = (share: number) => [
    font({
      family: "Geist-Medium",
      size: barWidth < WORDS_WIDTH * growth ? FONT_SIZE / growth : FONT_SIZE,
    }),
    frame({ height: HEIGHT, width: (barWidth * share) / shared }),
  ];
  return (
    <>
      <BottomFade solid={bottom + HEIGHT} />
      <Stack.Toolbar placement="bottom">
        <Stack.Toolbar.Spacer />
        <Stack.Toolbar.View>
          {/* The toolbar takes the item's size from its view's own width and
            height, not from what is inside it. */}
          <Host style={{ height: HEIGHT, width: barWidth }}>
            <HStack modifiers={[tint(foreground)]} spacing={0}>
              <Menu
                label={<Text modifiers={label(SHARES.schedule)}>Schedule</Text>}
                // Today first from the top, not first from the bar.
                modifiers={[menuOrder("fixed"), disabled(!canSchedule)]}
              >
                {scheduleDays(today).map((day) => (
                  <Button
                    key={day.label}
                    label={day.label}
                    onPress={() => onSchedule(day.date)}
                    systemImage={day.icon}
                  />
                ))}
                <Divider />
                <Button
                  label="Pick a date…"
                  onPress={onPickDate}
                  systemImage="calendar.badge.plus"
                />
              </Menu>
              <Menu
                label={<Text modifiers={label(SHARES.tag)}>Tag</Text>}
                modifiers={[
                  menuOrder("fixed"),
                  disabled(!hasTasks || tags.length === 0),
                ]}
              >
                {tags.map((tag) => {
                  const isOnAll = tasks.every((task) =>
                    task.tags.some((each) => each.id === tag.id)
                  );
                  return (
                    <Toggle
                      isOn={isOnAll}
                      key={tag.id}
                      label={tag.name}
                      onIsOnChange={() => onTag(tag.id, isOnAll)}
                    />
                  );
                })}
              </Menu>
              <Button modifiers={[disabled(!canComplete)]} onPress={onComplete}>
                <Text modifiers={label(SHARES.complete)}>Complete</Text>
              </Button>
              <Button
                modifiers={[tint(destructive), disabled(!hasTasks)]}
                onPress={onDelete}
              >
                <Text modifiers={label(SHARES.delete)}>Delete</Text>
              </Button>
            </HStack>
          </Host>
        </Stack.Toolbar.View>
        <Stack.Toolbar.Spacer />
      </Stack.Toolbar>
    </>
  );
}
