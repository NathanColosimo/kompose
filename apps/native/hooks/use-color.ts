import { useColorScheme } from "@/lib/color-scheme-context";
import { Colors } from "@/theme/colors";

export function useColor(
  colorName: keyof typeof Colors.light & keyof typeof Colors.dark
) {
  const { colorScheme } = useColorScheme();
  return Colors[colorScheme][colorName];
}
