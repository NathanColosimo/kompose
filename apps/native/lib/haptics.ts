import * as Haptics from "expo-haptics";

// A haptic that can't play (the simulator has none) is not an error.
const ignore = () => undefined;

export function selectionHaptic() {
  Haptics.selectionAsync().catch(ignore);
}

/** A tap: light as a control takes a touch, medium as something is picked up. */
export function impactHaptic(weight: "Light" | "Medium") {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle[weight]).catch(ignore);
}
