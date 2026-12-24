import { Stack } from "expo-router/stack";
import { CopyCheck, CopyMinus, X } from "lucide-react-native";
import { BarButton } from "@/components/ui/bar-button";
import type * as Ios from "./selection-header";

/** An Android bar's buttons are icons, without words. */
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
      <Stack.Toolbar.View>
        <BarButton icon={X} label="Done selecting" onPress={onDoneSelecting} />
      </Stack.Toolbar.View>
    </Stack.Toolbar>
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.View>
        <BarButton
          disabled={onToggleAll === null}
          icon={isAllSelected ? CopyMinus : CopyCheck}
          label={isAllSelected ? "Deselect all" : "Select all"}
          onPress={() => onToggleAll?.()}
        />
      </Stack.Toolbar.View>
    </Stack.Toolbar>
  </>
);
