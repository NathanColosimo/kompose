import calendar from "@expo/material-symbols/event.xml";
import { Stack } from "expo-router/stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleDays } from "@/components/tasks/schedule-days";
import { useBarMenuColors } from "@/hooks/use-bar-menu-colors";
import { useColor } from "@/hooks/use-color";
import { BAR_ICONS } from "@/lib/bar-icons";
import type * as Ios from "./selection-bar";

/** The height expo-router gives the toolbar. */
const HEIGHT = 64;

export const useSelectionBarRoom: typeof Ios.useSelectionBarRoom = (
  isShown
) => {
  const { bottom } = useSafeAreaInsets();
  return isShown ? HEIGHT + bottom : 0;
};

/** Material's floating toolbar, which has icons and no words. */
export const SelectionBar: typeof Ios.SelectionBar = ({
  canComplete,
  onComplete,
  onDelete,
  onPickDate,
  onSchedule,
  onTag,
  tags,
  tasks,
  today,
}) => {
  const hasTasks = tasks.length > 0;
  return (
    <Stack.Toolbar
      {...useBarMenuColors()}
      // The toolbar has no shadow: in the page's colour, or in a selected
      // row's, it would have no shape.
      backgroundColor={useColor("accent")}
      placement="bottom"
      tintColor={useColor("foreground")}
    >
      <Stack.Toolbar.Menu
        accessibilityLabel="Schedule"
        disabled={!hasTasks}
        icon={calendar}
      >
        {scheduleDays(today).map((day) => (
          <Stack.Toolbar.MenuAction
            key={day.label}
            onPress={() => onSchedule(day.date)}
          >
            {day.label}
          </Stack.Toolbar.MenuAction>
        ))}
        <Stack.Toolbar.MenuAction onPress={onPickDate}>
          Pick date…
        </Stack.Toolbar.MenuAction>
      </Stack.Toolbar.Menu>
      <Stack.Toolbar.Menu
        accessibilityLabel="Tag"
        disabled={!hasTasks || tags.length === 0}
        icon={BAR_ICONS.tags}
      >
        {tags.map((tag) => {
          const isOnAll = tasks.every((task) =>
            task.tags.some((each) => each.id === tag.id)
          );
          return (
            <Stack.Toolbar.MenuAction
              isOn={isOnAll}
              key={tag.id}
              onPress={() => onTag(tag.id, isOnAll)}
            >
              {tag.name}
            </Stack.Toolbar.MenuAction>
          );
        })}
      </Stack.Toolbar.Menu>
      <Stack.Toolbar.Button
        accessibilityLabel="Complete"
        disabled={!canComplete}
        icon={BAR_ICONS.save}
        onPress={onComplete}
      />
      <Stack.Toolbar.Button
        accessibilityLabel="Delete"
        disabled={!hasTasks}
        icon={BAR_ICONS.delete}
        onPress={onDelete}
        tintColor={useColor("destructive")}
      />
    </Stack.Toolbar>
  );
};
