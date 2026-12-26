import { useNavigation } from "expo-router";
import { Stack } from "expo-router/stack";
import { useShortcuts } from "@/components/workspace/shortcuts";

/**
 * The ✕ of a tab's own sheet, and its Escape key: the focus stays on the page
 * at the side (`sheetRouter`), so Escape closed that one, under the sheet.
 */
export function SheetClose({ label }: { label: string }) {
  const navigation = useNavigation();
  const close = () => navigation.goBack();
  useShortcuts({ close }, true);
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        accessibilityLabel={label}
        icon="xmark"
        onPress={close}
      />
    </Stack.Toolbar>
  );
}
