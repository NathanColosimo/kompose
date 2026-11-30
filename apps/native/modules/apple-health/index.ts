import { requireOptionalNativeModule } from "expo";

/** See `ios/AppleHealthModule.swift`. */
interface AppleHealthModule {
  dailySums: (
    identifier: string,
    unit: string,
    startDate: string | null,
    endDate: string
  ) => Promise<{ date: string; value: number }[]>;
  requestAuthorization: (identifiers: string[]) => Promise<void>;
}

/** Null where there is no HealthKit, such as on Android. */
export default requireOptionalNativeModule<AppleHealthModule>("AppleHealth");
