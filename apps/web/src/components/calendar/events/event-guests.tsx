import type { GuestEdit } from "@kompose/google-cal/event-guests";
import {
  enterGuests,
  eventPeople,
  guestAnswer,
  readGuestEmails,
} from "@kompose/google-cal/event-guests";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  findPeople,
  useKnownPeople,
} from "@kompose/state/hooks/use-known-people";
import { useAtomValue } from "jotai";
import { Users, XIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { EditorRow, TEXT } from "@/components/editor-row";
import { Button } from "@/components/ui/button";
import {
  Autocomplete,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import { isPhoneAtom } from "@/state/sidebar";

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
  const fieldRef = useRef<HTMLInputElement>(null);
  // Not while an address is still being typed.
  const [checked, setChecked] = useState(false);
  const isPhone = useAtomValue(isPhoneAtom);
  const [isListOpen, setIsListOpen] = useState(false);
  const { known, readAgain } = useKnownPeople();
  const change = event && !event.organizer?.self ? undefined : onEdit;
  const people = eventPeople(event?.attendees).filter(
    ({ email }) => !(email && edit.remove.includes(email))
  );
  const count = people.length + edit.add.length;
  if (!(count || change)) {
    return null;
  }
  const problem = checked ? problemWith(edit.text) : "";
  // A whole address is taken as typed.
  const found =
    isListOpen && !readGuestEmails(edit.text).emails.length
      ? findPeople(known, edit.text)
          .filter(
            ([email]) =>
              !(
                edit.add.includes(email) ||
                people.some((guest) => guest.email?.toLowerCase() === email)
              )
          )
          .slice(0, 6)
      : [];
  const enter = (text: string) => {
    flushSync(() => {
      change?.(enterGuests(edit, text, event?.attendees));
      setChecked(true);
    });
    // The new row pushes the field down, in a long form under its last row.
    fieldRef.current?.scrollIntoView({ block: "nearest" });
  };
  return (
    <EditorRow icon={<Users />}>
      <section aria-label="Guests">
        {count > 1 ? (
          <p className={cn(TEXT, "text-muted-foreground")}>{count} guests</p>
        ) : null}
        <ul>
          {people.map((guest) => {
            const { displayName, email } = guest;
            const name = displayName ?? known.get(email?.toLowerCase() ?? "");
            return (
              <GuestRow
                answer={guestAnswer(guest)}
                detail={name && email}
                key={email ?? guest.id ?? displayName}
                name={`${name ?? email ?? "Guest"}${guest.self && ownCalendar ? " (you)" : ""}`}
                onRemove={
                  change && email && !guest.organizer && !guest.self
                    ? () => change({ ...edit, remove: [...edit.remove, email] })
                    : undefined
                }
                spaced={Boolean(change)}
              />
            );
          })}
          {edit.add.map((email) => (
            <GuestRow
              answer="New"
              detail={known.get(email) && email}
              key={email}
              name={known.get(email) ?? email}
              onRemove={() =>
                change?.({
                  ...edit,
                  add: edit.add.filter((added) => added !== email),
                })
              }
              spaced
            />
          ))}
        </ul>
        {change ? (
          // The problem goes beside the address: under it, it would move Save
          // away from the click that shows it.
          <div className="flex items-center gap-2">
            <Autocomplete
              autoHighlight
              filter={null}
              items={found.map(([email]) => email)}
              // Enter still takes someone when the mouse has crossed the list.
              keepHighlight
              onOpenChange={setIsListOpen}
              onValueChange={(text, { reason }) => {
                // On a closed list, Escape would empty the field.
                if (reason === "escape-key") {
                  return;
                }
                if (reason === "item-press" || ENDS_ADDRESS.test(text)) {
                  enter(text);
                  return;
                }
                change({ ...edit, text });
                setChecked(false);
              }}
              open={found.length > 0}
              value={edit.text}
            >
              <ComboboxInput
                aria-describedby={problemId}
                aria-invalid={Boolean(problem)}
                aria-label="Add guests by email"
                autoCapitalize="none"
                autoComplete="off"
                inputMode="email"
                onBlur={() => setChecked(true)}
                // The events may have come in since the editor opened.
                onFocus={readAgain}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    // On an open list it takes who's lit.
                    if (!found.length) {
                      enter(edit.text);
                    }
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData("text").trim();
                  // The field itself would run a column's lines together. A name
                  // is for the list.
                  if (SEVERAL_WORDS.test(pasted) && pasted.includes("@")) {
                    e.preventDefault();
                    enter(`${edit.text}\n${pasted}`);
                  }
                }}
                placeholder={count ? "Add guests" : "Add guests by email"}
                ref={fieldRef}
                showClear={false}
                spellCheck={false}
              />
              {/* On a phone the keyboard leaves no room below the field. */}
              <ComboboxContent side={isPhone ? "top" : "bottom"}>
                <ComboboxList
                  aria-label="Suggested guests"
                  className="max-h-[min(--spacing(63),var(--available-height))]"
                >
                  {found.map(([email, name]) => (
                    <ComboboxItem key={email} value={email}>
                      <div className="min-w-0 wrap-anywhere">
                        <p className="font-medium">{name}</p>
                        <p className="text-muted-foreground">{email}</p>
                      </div>
                    </ComboboxItem>
                  ))}
                </ComboboxList>
              </ComboboxContent>
            </Autocomplete>
            <p
              className="text-destructive max-w-3/5 shrink-0 truncate text-xs"
              id={problemId}
              role="alert"
              title={problem}
            >
              {problem}
            </p>
          </div>
        ) : null}
      </section>
    </EditorRow>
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
  /** With room for the ×, so the answers of a list that has some stand in line. */
  spaced: boolean;
}) {
  return (
    <li className="group phone:min-h-11 flex items-center gap-2">
      <p className={cn(TEXT, "phone:py-1")}>
        {name}
        {detail && (
          <span className="phone:block phone:text-sm text-muted-foreground">
            {" "}
            {detail}
          </span>
        )}
      </p>
      <span className="text-muted-foreground flex shrink-0 items-center text-xs">
        {answer}
        <span className={cn("flex justify-center", spaced && "phone:w-11 w-7")}>
          {onRemove ? (
            <Button
              aria-label={`Remove ${name}`}
              className="*:opacity-0 group-hover:*:opacity-100 focus-visible:*:opacity-100 pointer-coarse:*:opacity-100"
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
      </span>
    </li>
  );
}
