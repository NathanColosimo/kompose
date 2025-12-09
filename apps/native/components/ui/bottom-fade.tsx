import { View } from "react-native";
import { useColor } from "@/hooks/use-color";

/**
 * An `hsl()` colour with no opacity, for a fade to start from: from
 * `transparent` a fade passes through grey.
 */
export const clear = (color: string) =>
  color.replace("hsl(", "hsla(").replace(")", ", 0)");

/** A list fades to the page's colour over this much, above `solid`. */
const FADE_PT = 24;

/**
 * The foot of a list that runs under glass at the bottom of the screen (the
 * tab bar, the Today button, the bar for selected tasks): the page's colour,
 * solid for the bottom `solid` points and fading out above them. Glass shows
 * what is under it, and a row's words read through the glass's own. iOS's
 * own soft scroll edge does this only for the scroll view it follows, which
 * the Agenda's list is not. Render it after the list.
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
