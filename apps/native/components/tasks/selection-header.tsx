import { Stack } from "expo-router/stack";
import { BAR_BUTTON_FONT } from "@/lib/stack-options";

/** The Tasks bar while tasks are selected. */
export function SelectionHeader({
  isAllSelected,
  onDoneSelecting,
  onToggleAll,
  selectedCount,
}: {
  isAllSelected: boolean;
  onDoneSelecting: () => void;
  /** Null while no task is shown. */
  onToggleAll: (() => void) | null;
  selectedCount: number;
}) {
  return (
    <>
      <Stack.Screen
        options={{
          headerTitle:
            selectedCount === 0 ? "Select Tasks" : `${selectedCount} Selected`,
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          disabled={onToggleAll === null}
          onPress={() => onToggleAll?.()}
          style={BAR_BUTTON_FONT}
        >
          {isAllSelected ? "Deselect All" : "Select All"}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button onPress={onDoneSelecting} style={BAR_BUTTON_FONT}>
          Done
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}
