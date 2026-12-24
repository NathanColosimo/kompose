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
    <EditorRow icon={<Mail />}>
      {/* At large text the answers go under it: beside them it would be one
          letter wide. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className={cn(TEXT, "w-auto grow basis-20")}>
          Going?
          {organizer ? (
            <span className="text-muted-foreground block text-xs">
              Invited by {organizer}
            </span>
          ) : null}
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
