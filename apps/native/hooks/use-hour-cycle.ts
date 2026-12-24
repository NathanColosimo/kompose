import { setHourCycle } from "@kompose/state/temporal-utils";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";
import HourClock from "@/modules/hour-clock";

/**
 * The clock the phone is set to. Hermes asks iOS for it, but on Android it
 * goes by the language alone, so there every format is told.
 */
function readHourCycle() {
  if (!HourClock) {
    return;
  }
  return HourClock.is24Hour() ? ("h23" as const) : ("h12" as const);
}

let hourCycle = readHourCycle();
setHourCycle(hourCycle);

function followPhone(onChange: () => void) {
  const subscription = AppState.addEventListener("change", () => {
    hourCycle = readHourCycle();
    setHourCycle(hourCycle);
    onChange();
  });
  return () => subscription.remove();
}

/** Changes as the app comes back from the phone's settings. */
export const useHourCycle = () =>
  useSyncExternalStore(followPhone, () => hourCycle);
