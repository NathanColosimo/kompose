import type { EventGuest } from "@kompose/google-cal/event-guests";
import {
  eventPeople,
  guestAnswer,
  invitationAnswer,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { View } from "react-native";
import { FormItem, FormRow, FormSection } from "@/components/form/form";
import { Text } from "@/components/ui/text";

export function EventReply({
  event,
  ownCalendar,
}: {
  event: GoogleEvent | undefined;
  ownCalendar: boolean;
}) {
  const answer = invitationAnswer(event, ownCalendar);
  if (!answer) {
    return null;
  }
  const organizer = event?.organizer?.displayName ?? event?.organizer?.email;
  return (
    <FormSection footer={organizer ? `Invited by ${organizer}` : undefined}>
      <FormRow
        label="Your answer"
        trailing={
          <Text className="text-muted-foreground pr-1 text-[15px]">
            {answer}
          </Text>
        }
      />
    </FormSection>
  );
}

function GuestRow({
  guest,
  ownCalendar,
}: {
  guest: EventGuest;
  ownCalendar: boolean;
}) {
  const name = guest.displayName ?? guest.email ?? "Guest";
  // On a shared calendar, `self` is the person whose calendar it is.
  const isYou = guest.self && ownCalendar;
  const answer = guestAnswer(guest);
  return (
    <View
      accessibilityLabel={`${isYou ? "You" : name}, ${answer}`}
      accessible
      className="bg-card min-h-[52px] flex-row items-center justify-between gap-3 py-2 pr-4 pl-4"
    >
      <View className="min-w-0 flex-1">
        {/* An address is cut in its middle, so who it is and where they
            are both stay. */}
        <Text
          className="text-[17px]"
          ellipsizeMode={guest.displayName ? "tail" : "middle"}
          numberOfLines={guest.displayName ? 2 : 1}
        >
          {isYou ? `${name} (you)` : name}
        </Text>
        {guest.displayName && guest.email ? (
          <Text
            className="text-muted-foreground text-[13px]"
            ellipsizeMode="middle"
            numberOfLines={1}
          >
            {guest.email}
          </Text>
        ) : null}
      </View>
      <Text className="text-muted-foreground shrink-0 text-[15px]">
        {answer}
      </Text>
    </View>
  );
}

export function EventGuests({
  event,
  ownCalendar,
}: {
  event: GoogleEvent | undefined;
  ownCalendar: boolean;
}) {
  const people = eventPeople(event?.attendees);
  if (people.length === 0) {
    return null;
  }
  return (
    <FormSection
      title={people.length > 1 ? `Guests · ${people.length}` : "Guests"}
    >
      {people.map((guest) => (
        // Google gives every guest an email.
        <FormItem key={guest.email ?? guest.id ?? guest.displayName ?? ""}>
          <GuestRow guest={guest} ownCalendar={ownCalendar} />
        </FormItem>
      ))}
    </FormSection>
  );
}
