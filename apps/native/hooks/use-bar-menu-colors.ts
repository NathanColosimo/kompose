import { useColorScheme } from "@/lib/color-scheme-context";
import { MENU_BACKGROUND } from "@/lib/theme";

/** For a `Stack.Toolbar` with menus. Only Android has these props. */
export function useBarMenuColors() {
  const { colorScheme } = useColorScheme();
  return {
    backgroundColor: MENU_BACKGROUND[colorScheme],
    // Unset, a button is drawn on `backgroundColor` too.
    buttonContainerColor: "transparent",
  };
}
