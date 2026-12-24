import type { RespondToEventInput } from "@kompose/api/routers/google-cal/contract";
import type {
  EventAnswer,
  EventGuest,
  GuestEdit,
} from "@kompose/google-cal/event-guests";
import {
  ANSWER_WORDS,
  ENDS_ADDRESS,
  EVENT_ANSWERS,
  enterGuests,
  eventPeople,
  eventReply,
  guestAnswer,
  guestProblem,
  isInvitation,
  NO_GUEST_EDIT,
  SEVERAL_WORDS,
  withGuestChanges,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { useGoogleEventMutations } from "@kompose/state/hooks/use-google-event-mutations";
import { UserPlus, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { EventDraft } from "@/components/calendar/calendar-editor-types";
import {
  animateFormLayout,
  FormChip,
  FormItem,
  FormRow,
  FormSection,
  FormTextArea,
} from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { askAnswerScope } from "@/lib/scope-alert";
import { cn } from "@/lib/utils";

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

function GuestRow({
  answer,
  className,
  guest,
}: {
  answer: string;
  className?: string;
  guest: EventGuest;
}) {
  const name = guest.displayName ?? guest.email ?? "Guest";
  return (
    <View
      accessibilityLabel={`${guest.self ? "You" : name}, ${answer}`}
      accessible
      className={cn(
        "min-h-[52px] flex-1 flex-row flex-wrap content-center items-center justify-between gap-x-3 py-2 pl-4",
        className
      )}
    >
      {/* At the largest text the answer goes under the name. */}
      <View className="min-w-[60%] flex-1">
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

function AddGuestRow({
  onEnter,
  onType,
  text,
}: {
  onEnter: (text: string) => void;
  onType: (text: string) => void;
  text: string;
}) {
  // Not while an address is still being typed.
  const [isChecked, setIsChecked] = useState(false);
  const problem = isChecked && guestProblem(text);

  function enter(typed: string) {
    onEnter(typed);
    setIsChecked(true);
  }

  return (
    <FormItem className="px-4" revealWhenFocused>
      <View className="flex-row items-center gap-3">
        <Icon as={UserPlus} className="text-muted-foreground" size={18} />
        <View className="flex-1 py-3.5">
          <FormTextArea
            accessibilityLabel="Guest email"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            className="font-sans text-[17px]"
            keyboardType="email-address"
            name="guest"
            onBlur={() => enter(text)}
            onChangeText={(next) => {
              // Text typed before a paste isn't part of its first address.
              const before = next.startsWith(text) ? text : "";
              const added = next.slice(before.length);
              const isPasted =
                next.length > text.length + 1 &&
                SEVERAL_WORDS.test(added.trim());
              if (isPasted || ENDS_ADDRESS.test(next)) {
                enter(`${before}\n${added}`);
              } else {
                onType(next);
                setIsChecked(false);
              }
            }}
            onSubmitEditing={() => enter(text)}
            placeholder="Add a guest"
            returnKeyType="next"
            spellCheck={false}
            // Return on an empty row ends the list.
            submitBehavior={text.trim() ? "submit" : "blurAndSubmit"}
            value={text}
          />
        </View>
      </View>
      {/* In the row, so it's above the keyboard with it. */}
      {problem ? (
        <Text className="text-destructive pb-3 pl-[30px] text-[13px] leading-snug">
          {problem}
        </Text>
      ) : null}
    </FormItem>
  );
}

/** Only the organizer changes the guests, so on an invitation it's a list. */
export function EventGuests({
  edit = NO_GUEST_EDIT,
  event,
  onEdit,
}: {
  edit?: GuestEdit;
  /** Undefined for a new event. */
  event: GoogleEvent | undefined;
  onEdit?: (edit: GuestEdit) => void;
}) {
  const change = event && !event.organizer?.self ? undefined : onEdit;
  const people = eventPeople(withGuestChanges(event?.attendees, edit));
  if (!(people.length || change)) {
    return null;
  }

  function remove(email: string) {
    animateFormLayout();
    change?.(
      edit.add.includes(email)
        ? { ...edit, add: edit.add.filter((added) => added !== email) }
        : { ...edit, remove: [...edit.remove, email] }
    );
  }

  // No heading over "Add a guest" alone: every new event's page has that row.
  const title = people.length > 1 ? `Guests · ${people.length}` : "Guests";
  // In line with the answers beside a button.
  const noButton = change ? "pr-12" : "pr-4";
  return (
    <FormSection title={people.length ? title : undefined}>
      {people.map((guest) => {
        const { displayName, email } = guest;
        const canRemove = change && email && !guest.organizer && !guest.self;
        return (
          // Google gives every guest an email.
          <FormItem
            className="bg-card flex-row items-center"
            key={email ?? guest.id ?? displayName ?? ""}
          >
            <GuestRow
              answer={
                email && edit.add.includes(email) ? "New" : guestAnswer(guest)
              }
              className={canRemove ? undefined : noButton}
              guest={guest}
            />
            {canRemove ? (
              <Pressable
                accessibilityLabel={`Remove ${displayName ?? email}`}
                accessibilityRole="button"
                className="mr-1 size-11 items-center justify-center active:opacity-50"
                onPress={() => remove(email)}
              >
                <Icon as={X} className="text-muted-foreground" size={16} />
              </Pressable>
            ) : null}
          </FormItem>
        );
      })}
      {change ? (
        <AddGuestRow
          onEnter={(text) => change(enterGuests(edit, text, event?.attendees))}
          onType={(text) => change({ ...edit, text })}
          text={edit.text}
        />
      ) : null}
    </FormSection>
  );
}
