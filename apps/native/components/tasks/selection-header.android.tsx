import deselectAll from "@expo/material-symbols/deselect.xml";
import selectAll from "@expo/material-symbols/select_all.xml";
import { Stack } from "expo-router/stack";
import { BAR_ICONS } from "@/lib/bar-icons";
import type * as Ios from "./selection-header";

/** An Android bar's buttons are icons: expo-router draws none with only words. */
export const SelectionHeader: typeof Ios.SelectionHeader = ({
  isAllSelected,
  onDoneSelecting,
  onToggleAll,
  selectedCount,
}) => (
  <>
    <Stack.Screen
      options={{
        headerTitle:
          selectedCount === 0 ? "Select tasks" : `${selectedCount} selected`,
      }}
    />
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        accessibilityLabel="Done selecting"
        icon={BAR_ICONS.close}
        onPress={onDoneSelecting}
      />
    </Stack.Toolbar>
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        accessibilityLabel={isAllSelected ? "Deselect all" : "Select all"}
        disabled={onToggleAll === null}
        icon={isAllSelected ? deselectAll : selectAll}
        onPress={() => onToggleAll?.()}
      />
    </Stack.Toolbar>
  </>
);
