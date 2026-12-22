import type { EventAnswer } from "@kompose/google-cal/event-guests";
import {
  EVENT_ANSWERS,
  eventReply,
  isInvitation,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Button } from "@/components/ui/button";

export const ANSWER_WORDS: Record<EventAnswer, string> = {
  accepted: "Yes",
  declined: "No",
  tentative: "Maybe",
};

/** In a box of its own: an answer saves at once, the fields wait for Save. */
export function InvitationAnswer({
  event,
  onAnswer,
  ownCalendar,
}: {
  event: GoogleEvent | undefined;
  onAnswer: ((answer: EventAnswer) => void) | undefined;
  /** On a shared calendar the invitation is its owner's to answer. */
  ownCalendar: boolean;
}) {
  if (!(event && onAnswer && ownCalendar && isInvitation(event))) {
    return null;
  }
  const reply = eventReply(event);
  const organizer = event.organizer?.displayName ?? event.organizer?.email;
  return (
    <div className="bg-muted/40 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs">
      <div className="min-w-0">
        <p className="font-medium">Going?</p>
        {organizer ? (
          <p className="text-muted-foreground wrap-anywhere">
            Invited by {organizer}
          </p>
        ) : null}
      </div>
      <fieldset aria-label="Your answer" className="flex shrink-0 gap-1.5">
        {EVENT_ANSWERS.map((answer) => (
          <Button
            aria-pressed={reply === answer}
            className="h-8 min-w-13"
            key={answer}
            onClick={() => onAnswer(answer)}
            type="button"
            variant={reply === answer ? "default" : "outline"}
          >
            {ANSWER_WORDS[answer]}
          </Button>
        ))}
      </fieldset>
    </div>
  );
}
