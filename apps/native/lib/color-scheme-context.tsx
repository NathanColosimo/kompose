import { getItemAsync, setItemAsync } from "expo-secure-store";
import Monitor from "lucide-react-native/icons/monitor";
import Moon from "lucide-react-native/icons/moon";
import Sun from "lucide-react-native/icons/sun";
import { useColorScheme as useSystemColorScheme } from "react-native";
import { Uniwind, useUniwind } from "uniwind";

const THEME_STORAGE_KEY = "kompose-color-scheme";

export const colorSchemeOptions = [
  { icon: Sun, label: "Light", value: "light" },
  { icon: Moon, label: "Dark", value: "dark" },
  { icon: Monitor, label: "System", value: "system" },
] as const;

type ColorSchemePreference = (typeof colorSchemeOptions)[number]["value"];

function isColorSchemePreference(
  value: string | null
): value is ColorSchemePreference {
  return colorSchemeOptions.some((option) => option.value === value);
}

function applyColorScheme(scheme: ColorSchemePreference): void {
  try {
    Uniwind.setTheme(scheme);
  } catch (error) {
    console.warn("[theme] Failed to apply color scheme", error);
  }
}

/**
 * Apply the preference saved by `setColorScheme`. Call once at app start.
 */
export function restoreColorScheme() {
  return getItemAsync(THEME_STORAGE_KEY)
    .then((value) => {
      if (isColorSchemePreference(value)) {
        applyColorScheme(value);
      }
    })
    .catch(() => {
      // Keep the default theme if SecureStore is unavailable.
    });
}

function setColorScheme(scheme: ColorSchemePreference): void {
  applyColorScheme(scheme);
  setItemAsync(THEME_STORAGE_KEY, scheme).catch(console.error);
}

/**
 * Color scheme state derived from the Uniwind theme - no provider needed.
 */
export function useColorScheme() {
  const { theme, hasAdaptiveThemes } = useUniwind();
  const systemColorScheme = useSystemColorScheme();

  let userPreference: ColorSchemePreference;
  if (hasAdaptiveThemes) {
    userPreference = "system";
  } else if (theme === "dark") {
    userPreference = "dark";
  } else {
    userPreference = "light";
  }

  const activeScheme = hasAdaptiveThemes ? systemColorScheme : theme;
  const colorScheme: "light" | "dark" =
    activeScheme === "dark" ? "dark" : "light";

  return {
    /** Current effective color scheme ("light" or "dark") */
    colorScheme,
    isDarkColorScheme: colorScheme === "dark",
    /** Set color scheme with persistence */
    setColorScheme,
    /** User's preference ("light", "dark", or "system") */
    userPreference,
  };
}
