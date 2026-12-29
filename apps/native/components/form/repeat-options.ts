export const REPEAT_FREQUENCIES = [
  { label: "Daily", value: "DAILY" },
  { label: "Weekly", value: "WEEKLY" },
  { label: "Monthly", value: "MONTHLY" },
  { label: "Yearly", value: "YEARLY" },
] as const;

export const REPEAT_ENDS = [
  { label: "On a date", value: "until" },
  { label: "After a number of times", value: "count" },
] as const;

/** The Ends chip abbreviates the choices in the menu. */
export const END_LABELS = { count: "After", until: "On" } as const;
