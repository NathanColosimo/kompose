import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { uuidv7 } from "uuidv7";

export function buildGoogleMeetConferenceData(): NonNullable<
  GoogleEvent["conferenceData"]
> {
  return {
    createRequest: {
      conferenceSolutionKey: {
        type: "hangoutsMeet",
      },
      requestId: uuidv7(),
    },
  };
}
