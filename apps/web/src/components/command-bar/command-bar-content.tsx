import { errorMessage } from "@kompose/state/errors";
import { useAtom } from "jotai";
import { CalendarPlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import type { CommandBarPick } from "@/state/command-bar";
import { commandBarTextAtom } from "@/state/command-bar";
import { CommandBarCreateTask } from "./command-bar-create-task";
import { FoundRow, useFound } from "./command-bar-found";

/** The most of one kind that are drawn: typing on narrows them down. */
const MOST_SHOWN = 30;

const selectText = (input: HTMLInputElement | null) => input?.select();

/**
 * The one list of the dashboard's dialog and of the desktop popup. See
 * documents/command-bar.md for its order.
 */
export function CommandBarContent({
  className,
  listsUnsaved = false,
  onPick,
}: {
  className?: string;
  listsUnsaved?: boolean;
  onPick: (pick: CommandBarPick) => void;
}) {
  const [search, setSearch] = useAtom(commandBarTextAtom);
  const listRef = useRef<HTMLDivElement>(null);
  const [openedAt] = useState(() => Temporal.Now.instant());
  const text = search.trim();
  const { done, earlier, error, events, first, isLoading, tasks } = useFound(
    text,
    openedAt
  );
  const hasAdded = !text && first.length > 0;

  const pick = (picked: CommandBarPick) => {
    // The new event's form doesn't take the words, so they stay here.
    if (!("newEvent" in picked)) {
      setSearch("");
    }
    onPick(picked);
  };
  const newEvent = (
    <CommandItem onSelect={() => pick({ newEvent: true })} value="new-event">
      <CalendarPlusIcon className="text-muted-foreground" />
      New event
      <CommandShortcut>
        <Kbd>C</Kbd>
      </CommandShortcut>
    </CommandItem>
  );
  const asksForEvent =
    !hasAdded &&
    ["new event", "create event"].some((name) =>
      name.startsWith(text.toLowerCase())
    );

  let status: string | null = null;
  if (error) {
    status = `Some calendars couldn’t be searched: ${errorMessage(error)}`;
  } else if (isLoading) {
    status = text ? "Searching…" : "Loading…";
  }

  return (
    <Command
      className={className}
      data-command-bar=""
      label="Command bar"
      onKeyDown={(event) => {
        // Tab completes a tag. The field is all that takes the focus here, and
        // the desktop popup would lose it.
        if (event.key === "Tab") {
          event.preventDefault();
          event.currentTarget
            .querySelector<HTMLElement>(
              '[aria-selected="true"][data-value^="tag:"]'
            )
            ?.click();
        }
      }}
      shouldFilter={false}
      size="lg"
    >
      <CommandInput
        autoFocus
        onKeyDown={(event) => {
          // Kept from the list: a held Enter would open the next row too, and
          // Home and End move in the typed text.
          if (
            ["Home", "End"].includes(event.key) ||
            (event.key === "Enter" && event.repeat)
          ) {
            event.stopPropagation();
          }
        }}
        onValueChange={(value) => {
          setSearch(value);
          // cmdk scrolls to the row that was selected before, not to the first.
          requestAnimationFrame(() => listRef.current?.scrollTo({ top: 0 }));
        }}
        placeholder="Search, or add “call mom tomorrow at 4”"
        ref={selectText}
        value={search}
      />
      <CommandList
        className="h-80"
        // A click leaves the focus in the field, so typing goes on there.
        onMouseDown={(event) => event.preventDefault()}
        // A resting mouse sends a move of 0 when the popup shows under it and, in
        // WebKit, when the list scrolls. cmdk would select the row it's on.
        onPointerMoveCapture={(event) => {
          if (event.movementX === 0 && event.movementY === 0) {
            event.stopPropagation();
          }
        }}
        ref={listRef}
      >
        {asksForEvent || first.length > 0 ? (
          <CommandGroup heading={hasAdded ? "Added" : undefined}>
            {asksForEvent ? newEvent : null}
            {first.map((found, index) => (
              <FoundRow
                found={found}
                // cmdk selects the first row when the selected one goes. So
                // the last task added gives way to the next one.
                key={hasAdded && index === 0 ? `last:${found.key}` : found.key}
                onPick={pick}
                search={text}
              />
            ))}
          </CommandGroup>
        ) : null}
        <CommandBarCreateTask
          listsUnsaved={listsUnsaved}
          onUpdateSearch={setSearch}
          search={search}
        />
        {asksForEvent ? null : (
          <CommandGroup className="pt-0">{newEvent}</CommandGroup>
        )}
        {Object.entries({
          Tasks: tasks,
          Events: events,
          Done: done,
          Earlier: earlier,
        }).map(([heading, found]) =>
          found.length > 0 ? (
            <CommandGroup heading={heading} key={heading}>
              {found.slice(0, MOST_SHOWN).map((each) => (
                <FoundRow
                  found={each}
                  key={each.key}
                  onPick={pick}
                  search={text}
                />
              ))}
            </CommandGroup>
          ) : null
        )}
        {status ? (
          <p className="text-muted-foreground px-5.5 py-2 text-xs">{status}</p>
        ) : null}
      </CommandList>
    </Command>
  );
}
