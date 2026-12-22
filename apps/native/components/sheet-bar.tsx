import { useRouter } from "expo-router";
import { Stack } from "expo-router/stack";
import { BAR_ICONS } from "@/lib/bar-icons";

/** A sheet's title and the button that closes it. */
export function SheetBar({
  closeLabel,
  title,
}: {
  closeLabel: "Cancel" | "Close";
  title: string;
}) {
  const router = useRouter();
  return (
    <>
      {/* `headerTitle`: a page's options in the inspector leave it blank. */}
      <Stack.Screen options={{ headerTitle: title }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel={closeLabel}
          icon={BAR_ICONS.close}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
    </>
  );
}
