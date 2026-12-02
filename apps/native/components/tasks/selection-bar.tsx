import { Button, Host, HStack, Menu, Text } from "@expo/ui/swift-ui";
import { disabled, frame, menuOrder, tint } from "@expo/ui/swift-ui/modifiers";
import { Stack } from "expo-router/stack";
import { useWindowDimensions } from "react-native";
import type { Temporal } from "temporal-polyfill";
import { scheduleDays } from "@/components/tasks/schedule-days";
import { useColor } from "@/hooks/use-color";

/** The bar's margin from each side of the screen, with the glass's own. */
const SIDE_MARGIN = 26;
const HEIGHT = 44;

/**
 * What can be done to the selected tasks: Schedule, Complete and Delete in
 * one bar, where the tab bar is while nothing is being selected.
 *
 * One item of the screen's native bottom toolbar, so that iOS draws one
 * piece of glass behind all three: it gives every toolbar button with a
 * text label a capsule of its own, and a row's details showed between them.
 *
 * The item is a SwiftUI host, not a React Native view. iOS turns off frame
 * layout on the view it puts in a toolbar, and React Native hands a plain
 * view it is done with to the next thing drawn, which then sat at the top
 * left of the screen. A host is not handed on.
 */
export function SelectionBar({
  canComplete,
  hasTasks,
  onComplete,
  onDelete,
  onSchedule,
  today,
}: {
  /** Whether a selected task is still to do. */
  canComplete: boolean;
  /** Whether any task is selected. */
  hasTasks: boolean;
  onComplete: () => void;
  onDelete: () => void;
  /** Called with the day picked from the Schedule menu, or null for none. */
  onSchedule: (date: Temporal.PlainDate | null) => void;
  today: Temporal.PlainDate;
}) {
  const { width } = useWindowDimensions();
  const foreground = useColor("foreground");
  const destructive = useColor("destructive");
  const barWidth = width - 2 * SIDE_MARGIN;
  // On each label, so that a third of the bar takes the touch, not its word.
  const third = frame({ height: HEIGHT, width: barWidth / 3 });
  return (
    <Stack.Toolbar placement="bottom">
      <Stack.Toolbar.Spacer />
      <Stack.Toolbar.View>
        {/* The toolbar takes the item's size from its view's own width and
            height, not from what is inside it. */}
        <Host style={{ height: HEIGHT, width: barWidth }}>
          <HStack modifiers={[tint(foreground)]} spacing={0}>
            <Menu
              label={<Text modifiers={[third]}>Schedule</Text>}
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
            </Menu>
            <Button modifiers={[disabled(!canComplete)]} onPress={onComplete}>
              <Text modifiers={[third]}>Complete</Text>
            </Button>
            <Button
              modifiers={[tint(destructive), disabled(!hasTasks)]}
              onPress={onDelete}
            >
              <Text modifiers={[third]}>Delete</Text>
            </Button>
          </HStack>
        </Host>
      </Stack.Toolbar.View>
      <Stack.Toolbar.Spacer />
    </Stack.Toolbar>
  );
}
