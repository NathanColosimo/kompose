export interface CalendarCreateSharedFields {
  description: string;
  durationMinutes: number;
  startDate: Date | null;
  startTime: string;
  title: string;
}

export interface CalendarCreateFormInterop {
  applySharedFields: (fields: CalendarCreateSharedFields) => void;
  getSharedFields: () => CalendarCreateSharedFields;
  /** Waits for the reading of the typed title in progress, if any (the event form). */
  settle?: () => Promise<void>;
}
