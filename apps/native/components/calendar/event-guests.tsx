import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { FormRow, FormSection } from "@/components/form/form";
import { Text } from "@/components/ui/text";

/** Google's `responseStatus` values, in words. */
const RESPONSES: Record<string, string> = {
  accepted: "Going",
  declined: "Not going",
  needsAction: "Invited",
  tentative: "Maybe",
};

/**
 * Who is invited to an event and what each answered. Read-only: guests are
 * changed in Google Calendar. Renders nothing for an event with no guests.
 */
export function EventGuests({ event }: { event: GoogleEvent | undefined }) {
  // Rooms are invited as guests too; they aren't people.
  const guests = (event?.attendees ?? []).filter((guest) => !guest.resource);
  if (guests.length === 0) {
    return null;
  }
  return (
    <FormSection title="Guests">
      {guests.map((guest) => (
        <FormRow
          key={guest.email ?? guest.id ?? guest.displayName}
          label={guest.displayName ?? guest.email ?? "Guest"}
          trailing={
            <Text className="text-muted-foreground pr-1 text-[15px]">
              {guest.organizer
                ? "Organizer"
                : (RESPONSES[guest.responseStatus ?? ""] ?? "Invited")}
            </Text>
          }
        />
      ))}
    </FormSection>
  );
}
