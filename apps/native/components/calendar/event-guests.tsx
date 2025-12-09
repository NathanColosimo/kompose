import type { EventResponse } from "@kompose/google-cal/schema";
import type { EventGuest } from "@kompose/state/google-event-guests";
import {
  eventPeople,
  eventReply,
  isInvitation,
  newGuestEmail,
  withEventReply,
} from "@kompose/state/google-event-guests";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { useSetAtom } from "jotai";
import React from "react";
import type { TextInputInstance } from "react-native";
import { Pressable, TextInput, View } from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import {
  animateFormLayout,
  FormChip,
  FormItem,
  FormRow,
  FormSection,
  useFormReveal,
} from "@/components/form/form";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { eventEditorDraftAtom } from "@/hooks/use-event-editor";
import { askScope } from "@/lib/scope-alert";

/** Google's `responseStatus` values, in words. */
const ANSWERED: Record<string, string> = {
  accepted: "Going",
  declined: "Not going",
  tentative: "Maybe",
};

const REPLIES: readonly { label: string; value: EventResponse }[] = [
  { label: "Yes", value: "accepted" },
  { label: "Maybe", value: "tentative" },
  { label: "No", value: "declined" },
];

const ANSWER_FAILED = "Couldn't save your answer to the invitation.";

/** Google takes an answer for one event or its whole series. */
const ANSWER_SCOPES = [
  { label: "Only this occurrence", value: "this" },
  { label: "Entire series", value: "all" },
] as const;

export function EventReply({ draft }: { draft: EventDraft }) {
  const setDraft = useSetAtom(eventEditorDraftAtom);
  const { respondToEvent } = useGoogleEventMutations();
  if (!(draft.mode === "edit" && isInvitation(draft.sourceEvent))) {
    return null;
  }
  const { eventId, sourceCalendar, sourceEvent } = draft;
  const current = eventReply(sourceEvent);
  const organizer =
    sourceEvent.organizer?.displayName ?? sourceEvent.organizer?.email;

  /**
   * The open page's draft is a copy of the event: a later save of other
   * fields then sends this answer, not the one before.
   */
  function show(reply: NonNullable<typeof current>) {
    setDraft((open) =>
      open?.mode === "edit" && open.eventId === eventId
        ? {
            ...open,
            attendees: withEventReply(open, reply).attendees,
            sourceEvent: withEventReply(open.sourceEvent, reply),
          }
        : open
    );
  }

  function answer(response: EventResponse, scope: "all" | "this") {
    show(response);
    respondToEvent.mutate(
      {
        ...sourceCalendar,
        eventId,
        failureMessage: ANSWER_FAILED,
        response,
        scope,
      },
      { onError: () => current && show(current) }
    );
  }

  function pick(response: EventResponse) {
    if (response === current) {
      return;
    }
    if (!sourceEvent.recurringEventId) {
      answer(response, "this");
      return;
    }
    askScope({
      message: "Answer for:",
      onPick: (scope) => answer(response, scope),
      options: ANSWER_SCOPES,
      title: "Answer recurring event",
    });
  }

  return (
    <FormSection footer={organizer ? `Invited by ${organizer}` : undefined}>
      <FormRow
        label="Going?"
        trailing={REPLIES.map((reply) => (
          <FormChip
            accessibilityLabel={`Going: ${reply.label}`}
            active={reply.value === current}
            key={reply.value}
            onPress={() => pick(reply.value)}
          >
            {reply.label}
          </FormChip>
        ))}
      />
    </FormSection>
  );
}

function GuestRow({ guest }: { guest: EventGuest }) {
  const name = guest.displayName ?? guest.email ?? "Guest";
  const answer = guest.organizer
    ? "Organizer"
    : (ANSWERED[guest.responseStatus ?? ""] ?? "Invited");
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

function RemoveAction({
  name,
  onPress,
}: {
  name: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={`Remove ${name}`}
      accessibilityRole="button"
      className="bg-destructive justify-center px-5 active:opacity-80"
      onPress={onPress}
    >
      <Text className="font-sans-medium text-[15px] text-white">Remove</Text>
    </Pressable>
  );
}

function AddGuestRow({
  guests,
  onAdd,
}: {
  guests: readonly EventGuest[];
  onAdd: (email: string) => void;
}) {
  const placeholderColor = useColor("textMuted");
  const textColor = useColor("text");
  const [typed, setTyped] = React.useState("");
  const email = newGuestEmail(typed, guests);
  const field = React.useRef<TextInputInstance>(null);
  const reveal = useFormReveal();
  // Each guest added pushes this row down a row: under the keyboard, were
  // the form not scrolled to keep it in sight for the next address.
  const count = guests.length;
  React.useLayoutEffect(() => {
    if (count && field.current?.isFocused()) {
      reveal(field.current);
    }
  }, [count, reveal]);

  function add() {
    if (email) {
      animateFormLayout();
      onAdd(email);
      setTyped("");
    }
  }

  return (
    <FormItem className="min-h-[52px] flex-row items-center gap-2 pr-3 pl-4">
      <TextInput
        accessibilityLabel="Add a guest by email"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        className="flex-1 py-3.5 font-sans text-[17px]"
        keyboardType="email-address"
        onChangeText={setTyped}
        onSubmitEditing={add}
        placeholder="Add a guest by email"
        placeholderTextColor={placeholderColor}
        ref={field}
        returnKeyType="done"
        selectionColor={textColor}
        style={{ color: textColor }}
        // Return adds the address and keeps the keyboard for the next one.
        submitBehavior="submit"
        value={typed}
      />
      <FormChip accessibilityLabel="Add guest" disabled={!email} onPress={add}>
        Add
      </FormChip>
    </FormItem>
  );
}

/** Without `onChange`, and for an invitation, the list is read-only. */
export function EventGuests({
  draft,
  onChange,
}: {
  draft: EventDraft;
  onChange?: (guests: EventGuest[]) => void;
}) {
  const guests = draft.attendees;
  const people = eventPeople(guests);
  const change =
    draft.mode === "edit" && isInvitation(draft.sourceEvent)
      ? undefined
      : onChange;
  if (people.length === 0 && !change) {
    return null;
  }

  function remove(guest: EventGuest) {
    animateFormLayout();
    change?.(guests.filter((each) => each !== guest));
  }

  return (
    <FormSection
      title={people.length > 1 ? `Guests · ${people.length}` : "Guests"}
    >
      {people.map((guest) => {
        // The organizer stays: an event's guests are theirs to invite.
        const removable = change && !guest.organizer;
        return (
          // Google gives every guest an email.
          <FormItem key={guest.email ?? guest.id ?? guest.displayName ?? ""}>
            {removable ? (
              <ReanimatedSwipeable
                overshootRight={false}
                renderRightActions={() => (
                  <RemoveAction
                    name={guest.displayName ?? guest.email ?? "guest"}
                    onPress={() => remove(guest)}
                  />
                )}
              >
                <GuestRow guest={guest} />
              </ReanimatedSwipeable>
            ) : (
              <GuestRow guest={guest} />
            )}
          </FormItem>
        );
      })}
      {change ? (
        <AddGuestRow
          guests={guests}
          onAdd={(email) =>
            change([...guests, { email, responseStatus: "needsAction" }])
          }
        />
      ) : null}
    </FormSection>
  );
}
