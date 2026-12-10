import { View } from "react-native";
import { useColor } from "@/hooks/use-color";

/**
 * An `hsl()` colour with no opacity, for a fade to start from: from
 * `transparent` a fade passes through grey.
 */
export const clear = (color: string) =>
  color.replace("hsl(", "hsla(").replace(")", ", 0)");

const FADE_PT = 24;

/**
 * Render it after the list. iOS's own soft scroll edge does this only for
 * the scroll view it follows, which the Agenda's list is not.
 */
export function BottomFade({ solid }: { solid: number }) {
  const background = useColor("background");
  return (
    <View
      className="absolute inset-x-0 bottom-0"
      pointerEvents="none"
      style={{
        backgroundImage: `linear-gradient(to bottom, ${clear(background)}, ${background} ${FADE_PT}px)`,
        height: solid + FADE_PT,
      }}
    />
  );
}
