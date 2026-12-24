import { requireOptionalNativeModule } from "expo";

/** The phone's "Use 24-hour format". Null on iOS, whose switch isn't read yet. */
export default requireOptionalNativeModule<{ is24Hour: () => boolean }>(
  "HourClock"
);
