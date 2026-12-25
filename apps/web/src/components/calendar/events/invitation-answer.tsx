import type { EventAnswer } from "@kompose/google-cal/event-guests";
import {
  ANSWER_WORDS,
  EVENT_ANSWERS,
  eventReply,
  isInvitation,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { Mail } from "lucide-react";
import { EditorRow, TEXT } from "@/components/editor-row";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Saves at once; the fields around it wait for Save. */
export function InvitationAnswer({
  event,
  isChanged,
  onAnswer,
  ownCalendar,
}: {
  event: GoogleEvent | undefined;
  /** Whether a field around it was edited. */
  isChanged: boolean;
  onAnswer: ((answer: EventAnswer) => void) | undefined;
  /** On a shared calendar the invitation is its owner's to answer. */
  ownCalendar: boolean;
}) {
  if (!(event && onAnswer && ownCalendar && isInvitation(event))) {
    return null;
  }
  const reply = eventReply(event);
  const organizer = event.organizer?.displayName ?? event.organizer?.email;
  // Google saves a guest's changes on their own copy of the event.
  const isOwnCopy = isChanged && !event.guestsCanModify;
  return (
    <EditorRow icon={<Mail />}>
      {/* At large text the answers go under it: beside them it would be one
          letter wide. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className={cn(TEXT, "w-auto grow basis-20")}>
          Going?
          {/* One over the other, with room for the longer: an address can take
              two lines, and the first change would move the form. */}
          <span className="text-muted-foreground grid text-xs *:col-start-1 *:row-start-1">
            {organizer ? (
              <span className={cn(isOwnCopy && "invisible")}>
                Invited by {organizer}
              </span>
            ) : null}
            {event.guestsCanModify ? null : (
              <span className={cn(isOwnCopy || "invisible")}>
                Only you see your changes
              </span>
            )}
          </span>
        </p>
        <fieldset aria-label="Your answer" className="flex flex-wrap gap-1">
          {EVENT_ANSWERS.map((answer) => (
            <Button
              aria-pressed={reply === answer}
              className="min-w-13"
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
    </EditorRow>
  );
}
