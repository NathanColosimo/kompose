import type { GuestEdit } from "@kompose/google-cal/event-guests";
import {
  enterGuests,
  eventPeople,
  guestAnswer,
  readGuestEmails,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { XIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const ENDS_ADDRESS = /[,;]\s*$/u;
const SEVERAL_WORDS = /[\s,;]/u;
/** In an address, not in a name beside it. */
const NOT_ASCII = /[^ -~](?=\S*@)|(?<=@\S*)[^ -~]/u;

function problemWith(text: string) {
  const { rest } = readGuestEmails(text);
  const letter = NOT_ASCII.exec(rest);
  if (letter) {
    return `Can't use “${letter[0]}” in an address: ${rest}`;
  }
  return rest && `Not an email address: ${rest}`;
}

/** Only the organizer changes the guests, so on an invitation it's a list. */
export function EventGuests({
  edit,
  event,
  onEdit,
  ownCalendar,
}: {
  edit: GuestEdit;
  /** Undefined for a new event. */
  event: GoogleEvent | undefined;
  onEdit?: (edit: GuestEdit) => void;
  ownCalendar: boolean;
}) {
  const problemId = useId();
  // Not while an address is still being typed.
  const [checked, setChecked] = useState(false);
  const change = event && !event.organizer?.self ? undefined : onEdit;
  const people = eventPeople(event?.attendees).filter(
    ({ email }) => !(email && edit.remove.includes(email))
  );
  const count = people.length + edit.add.length;
  if (!(count || change)) {
    return null;
  }
  const problem = checked ? problemWith(edit.text) : "";
  const enter = (text: string) => {
    change?.(enterGuests(edit, text, event?.attendees));
    setChecked(true);
  };
  return (
    <section className="space-y-2 text-xs">
      {/* The problem goes beside the title: under the field it would move
          Save away from the click that shows it. */}
      <div className="flex justify-between gap-3">
        <h3 className="text-muted-foreground shrink-0 font-medium">
          Guests{count > 1 && ` · ${count}`}
        </h3>
        <p className="text-destructive truncate" id={problemId} role="alert">
          {problem}
        </p>
      </div>
      {change ? (
        <Input
          aria-describedby={problemId}
          aria-invalid={Boolean(problem)}
          aria-label="Add guests by email"
          autoCapitalize="none"
          autoComplete="off"
          inputMode="email"
          onBlur={() => setChecked(true)}
          onChange={(e) => {
            const text = e.target.value;
            if (ENDS_ADDRESS.test(text)) {
              enter(text);
              return;
            }
            change({ ...edit, text });
            setChecked(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              enter(edit.text);
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData("text").trim();
            // The field itself would run a column's lines together.
            if (SEVERAL_WORDS.test(pasted)) {
              e.preventDefault();
              enter(`${edit.text}\n${pasted}`);
            }
          }}
          placeholder="Add guests by email"
          spellCheck={false}
          value={edit.text}
        />
      ) : null}
      {count ? (
        <ul className="space-y-2">
          {edit.add.map((email) => (
            <GuestRow
              answer="New"
              key={email}
              name={email}
              onRemove={() =>
                change?.({
                  ...edit,
                  add: edit.add.filter((added) => added !== email),
                })
              }
            />
          ))}
          {people.map((guest) => {
            const { displayName, email } = guest;
            const name = displayName ?? email ?? "Guest";
            return (
              <GuestRow
                answer={guestAnswer(guest)}
                detail={displayName && email}
                key={email ?? guest.id ?? displayName}
                name={guest.self && ownCalendar ? `${name} (you)` : name}
                onRemove={
                  change && email && !guest.organizer && !guest.self
                    ? () => change({ ...edit, remove: [...edit.remove, email] })
                    : undefined
                }
                spaced={Boolean(change)}
              />
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

/** A guest's button goes with the guest, and a key pressed next must work. */
function focusBeside(button: HTMLButtonElement) {
  const section = button.closest("section");
  const buttons = [...(section?.querySelectorAll("button") ?? [])];
  const at = buttons.indexOf(button);
  (
    buttons[at + 1] ??
    buttons[at - 1] ??
    section?.querySelector("input")
  )?.focus();
}

function GuestRow({
  answer,
  detail,
  name,
  onRemove,
  spaced,
}: {
  answer: string;
  detail?: string;
  name: string;
  onRemove?: () => void;
  /** Keeps a row without the button in line with those that have it. */
  spaced?: boolean;
}) {
  return (
    <li className="flex items-start justify-between gap-3 pointer-coarse:items-center">
      <div className="min-w-0 wrap-anywhere">
        <p>{name}</p>
        {detail && <p className="text-muted-foreground">{detail}</p>}
      </div>
      <span
        className={cn(
          "text-muted-foreground flex shrink-0 items-center gap-1",
          spaced && !onRemove && "pr-7 pointer-coarse:pr-9.5"
        )}
      >
        {answer}
        {onRemove ? (
          <Button
            aria-label={`Remove ${name}`}
            // A finger needs 44px, and the next one starts where it ends.
            className="-my-1 pointer-coarse:-mr-2.5 pointer-coarse:size-11"
            onClick={(e) => {
              onRemove();
              focusBeside(e.currentTarget);
            }}
            // A held Enter would take the next guests too.
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.repeat) {
                e.preventDefault();
              }
            }}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <XIcon />
          </Button>
        ) : null}
      </span>
    </li>
  );
}
