import type { RespondToEventInput } from "@kompose/api/routers/google-cal/contract";
import type { EventAnswer, EventGuest } from "@kompose/google-cal/event-guests";
import {
  ANSWER_WORDS,
  EVENT_ANSWERS,
  eventPeople,
  eventReply,
  guestAnswer,
  isInvitation,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { View } from "react-native";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import {
  FormChip,
  FormItem,
  FormRow,
  FormSection,
} from "@/components/form/form";
import { Text } from "@/components/ui/text";
import { askAnswerScope } from "@/lib/scope-alert";

/** On a shared calendar the invitation is its owner's to answer. */
export function EventReply({
  draft,
  ownCalendar,
}: {
  draft: EventDraft;
  ownCalendar: boolean;
}) {
  const { respondToEvent } = useGoogleEventMutations();
  if (
    !(draft.mode === "edit" && ownCalendar && isInvitation(draft.sourceEvent))
  ) {
    return null;
  }
  const { eventId, sourceCalendar, sourceEvent } = draft;
  const reply = eventReply(sourceEvent);
  const organizer =
    sourceEvent.organizer?.displayName ?? sourceEvent.organizer?.email;
  function give(response: EventAnswer) {
    const send = (scope: RespondToEventInput["scope"]) =>
      respondToEvent.mutate({ ...sourceCalendar, eventId, response, scope });
    if (sourceEvent.recurringEventId) {
      askAnswerScope(response, send);
    } else {
      send("this");
    }
  }
  return (
    <FormSection footer={organizer ? `Invited by ${organizer}` : undefined}>
      <FormRow
        label="Going?"
        trailing={EVENT_ANSWERS.map((answer) => (
          <FormChip
            active={answer === reply}
            key={answer}
            onPress={() => give(answer)}
          >
            {ANSWER_WORDS[answer]}
          </FormChip>
        ))}
      />
    </FormSection>
  );
}

function GuestRow({ guest }: { guest: EventGuest }) {
  const name = guest.displayName ?? guest.email ?? "Guest";
  const answer = guestAnswer(guest);
  return (
    <View
      accessibilityLabel={`${guest.self ? "You" : name}, ${answer}`}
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
          {guest.self ? `${name} (you)` : name}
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

export function EventGuests({ event }: { event: GoogleEvent | undefined }) {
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
          <GuestRow guest={guest} />
        </FormItem>
      ))}
    </FormSection>
  );
}
