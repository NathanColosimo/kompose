import { setHourCycle } from "@kompose/state/temporal-utils";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import HourClock from "@/modules/hour-clock";

let hourCycle: "h12" | "h23" | undefined;

/**
 * Hermes goes by the language alone, so every format is told what the phone is
 * set to. iOS's switch doesn't reach Hermes either, and isn't read yet.
 */
function readHourCycle() {
  if (HourClock) {
    hourCycle = HourClock.is24Hour() ? "h23" : "h12";
    setHourCycle(hourCycle);
  }
}

readHourCycle();

function followPhone(onChange: () => void) {
  const subscription = AppState.addEventListener("change", () => {
    readHourCycle();
    onChange();
  });
  return () => subscription.remove();
}

/** Changes as the app comes back from the phone's settings. */
export const useHourCycle = () =>
  useSyncExternalStore(followPhone, () => hourCycle);
