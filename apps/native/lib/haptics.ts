import * as Haptics from "expo-haptics";

// A haptic that can't play (the simulator has none) is not an error.
const ignore = () => undefined;

export const selectionHaptic = () => Haptics.selectionAsync().catch(ignore);
