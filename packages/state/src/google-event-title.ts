/** Google's own words for an event without a title. */
export const eventTitle = (event: { summary?: string | null }) =>
  event.summary || "(No title)";
