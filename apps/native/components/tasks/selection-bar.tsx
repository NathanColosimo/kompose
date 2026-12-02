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
import { Stack } from "expo-router/stack";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Temporal } from "temporal-polyfill";
import { scheduleDays } from "@/components/tasks/schedule-days";
import { BottomFade } from "@/components/ui/bottom-fade";
import { useColor } from "@/hooks/use-color";

/** The bar's margin from each side of the screen, with the glass's own. */
const SIDE_MARGIN = 26;
const HEIGHT = 44;
/** The header's buttons and the chips are in this face too. */
const LABEL_FONT = font({ family: "Sentient-Medium", size: 16 });
/**
 * How the bar's width is shared, so that the room between the words is
 * about the same: "Tag" is a third as long as "Complete".
 */
const SHARES = { complete: 1.2, delete: 0.95, schedule: 1.15, tag: 0.7 };

/**
 * What can be done to the selected tasks: Schedule, Tag, Complete and
 * Delete in one bar, where the tab bar is while nothing is being selected.
 *
 * One item of the screen's native bottom toolbar, so that iOS draws one
 * piece of glass behind all four: it gives every toolbar button with a
 * text label a capsule of its own, and a row's details showed between them.
 *
 * The item is a SwiftUI host, not a React Native view. iOS turns off frame
 * layout on the view it puts in a toolbar, and React Native hands a plain
 * view it is done with to the next thing drawn, which then sat at the top
 * left of the screen. A host is not handed on.
 *
 * The list ends above the bar (`BottomFade`). Render the bar after the
 * list.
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
  /** Whether a selected task is still to do. */
  canComplete: boolean;
  onComplete: () => void;
  onDelete: () => void;
  /** Called for "Pick date…", which is not a day the menu can name. */
  onPickDate: () => void;
  /** Called with the day picked from the Schedule menu, or null for none. */
  onSchedule: (date: Temporal.PlainDate | null) => void;
  /**
   * Called with the tag picked from the Tag menu, and whether every
   * selected task has it: it is then checked, and picking it takes it off
   * them all. Otherwise it goes on those that lack it.
   */
  onTag: (tagId: string, isOnAll: boolean) => void;
  /** Every tag, for the Tag menu. */
  tags: readonly { id: string; name: string }[];
  /** The selected tasks. */
  tasks: readonly { tags: readonly { id: string }[] }[];
  today: Temporal.PlainDate;
}) {
  const hasTasks = tasks.length > 0;
  const { width } = useWindowDimensions();
  const foreground = useColor("foreground");
  const destructive = useColor("destructive");
  // The bar sits on the screen's bottom inset.
  const { bottom } = useSafeAreaInsets();
  const barWidth = width - 2 * SIDE_MARGIN;
  const shared = Object.values(SHARES).reduce((sum, share) => sum + share, 0);
  // On each label, so that its part of the bar takes the touch, not its word.
  const label = (share: number) => [
    LABEL_FONT,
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
                modifiers={[menuOrder("fixed"), disabled(!hasTasks)]}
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
                  label="Pick date…"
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
