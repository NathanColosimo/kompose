/** Monday first, matching Temporal dayOfWeek and the order of BYDAY codes. */
export const RECURRENCE_DAYS = [
  { label: "Mon", shortLabel: "M", value: "MO" },
  { label: "Tue", shortLabel: "T", value: "TU" },
  { label: "Wed", shortLabel: "W", value: "WE" },
  { label: "Thu", shortLabel: "T", value: "TH" },
  { label: "Fri", shortLabel: "F", value: "FR" },
  { label: "Sat", shortLabel: "S", value: "SA" },
  { label: "Sun", shortLabel: "S", value: "SU" },
] as const;
