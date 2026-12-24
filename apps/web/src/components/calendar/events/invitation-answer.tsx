import type { EventAnswer } from "@kompose/google-cal/event-guests";
import {
  ANSWER_WORDS,
  EVENT_ANSWERS,
  eventReply,
  isInvitation,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Button } from "@/components/ui/button";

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
    <div className="bg-muted/40 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-md border px-3 py-2 text-xs">
      {/* At large text the answers go under it: beside them it would be one
          letter wide. */}
      <div className="min-w-0 grow basis-20">
        <p className="font-medium">Going?</p>
        {organizer ? (
          <p className="text-muted-foreground wrap-anywhere">
            Invited by {organizer}
          </p>
        ) : null}
      </div>
      <fieldset aria-label="Your answer" className="flex flex-wrap gap-1.5">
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
