import { Stack } from "expo-router/stack";
import { BAR_ICONS } from "@/lib/bar-icons";

/** A sheet's title and the button that closes it. */
export function SheetBar({
  closeLabel,
  onClose,
  title,
}: {
  closeLabel: "Cancel" | "Close";
  onClose: () => void;
  title: string;
}) {
  return (
    <>
      {/* `headerTitle`: a page's options in the inspector leave it blank. */}
      <Stack.Screen options={{ headerTitle: title }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel={closeLabel}
          icon={BAR_ICONS.close}
          onPress={() => onClose()}
        />
      </Stack.Toolbar>
    </>
  );
}
