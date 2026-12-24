import { requireOptionalNativeModule } from "expo";

/** The phone's "Use 24-hour format". Null on iOS, which has no need of it. */
export default requireOptionalNativeModule<{ is24Hour: () => boolean }>(
  "HourClock"
);
