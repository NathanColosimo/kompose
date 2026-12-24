import { requireNativeModule } from "expo";

/** iOS's "24-Hour Time" and Android's "Use 24-hour format". */
export default requireNativeModule<{ is24Hour: () => boolean }>("HourClock");
