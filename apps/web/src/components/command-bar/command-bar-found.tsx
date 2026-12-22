"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { errorMessage } from "@kompose/state/errors";
import type { EventRow } from "@kompose/state/event-search";
import { eventsFound } from "@kompose/state/event-search";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { fold } from "@kompose/state/match-parts";
import { useAtomValue } from "jotai";
import { SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { EventResult, useComingRows } from "./command-bar-search-events";
import { useTaskSearch } from "./command-bar-search-tasks";

/** How many a group lists. One more row opens the page with all. */
const SHOWN = 5;

/** Shorter text finds only the coming events. See documents/command-bar.md. */
const LETTERS_ASKED = 3;

function FoundGroup<T>({
  heading,
  onShowAll,
  query,
  row,
  rows,
  showAll,
  title,
}: {
  heading: string;
  onShowAll: () => void;
  query: string;
  row: (each: T) => ReactNode;
  rows: T[];
  showAll: string;
  title: (each: T) => string;
}) {
  if (!query || rows.length === 0) {
    return null;
  }
  const isByNotes = (each: T) => !fold(title(each)).includes(fold(query));
  return (
    <CommandGroup heading={heading}>
      {rows
        .toSorted((a, b) => Number(isByNotes(a)) - Number(isByNotes(b)))
        .slice(0, SHOWN)
        .map(row)}
      {rows.length > SHOWN && (
        <CommandItem onSelect={onShowAll} value={`all:${heading}`}>
          <SearchIcon className="text-muted-foreground" />
          {showAll}
        </CommandItem>
      )}
    </CommandGroup>
  );
}

/**
 * What the text finds, around `children`, the row that creates a task. Only
 * what the browser has already goes above it, so the first row, which Enter
 * picks, never waits on the server. What the server finds goes last, where
 * it moves no other row.
 */
export function Found({
  children,
  hasCalendar,
  onEditorClosed,
  onShowEvents,
  onShowTasks,
  search,
  selectionMode,
}: {
  children: ReactNode;
  hasCalendar: boolean;
  onEditorClosed: (key: string) => void;
  onShowEvents: () => void;
  onShowTasks: () => void;
  search: string;
  selectionMode: "desktop-popup" | "local";
}) {
  const { done, row, todo } = useTaskSearch({ search, selectionMode });
  const tasks = {
    onShowAll: onShowTasks,
    query: search.trim(),
    row,
    showAll: "All matching tasks",
    title: (task: (typeof todo)[number]) => task.title,
  };
  const createAndDone = (
    <>
      {children}
      <FoundGroup
        {...tasks}
        heading="Done"
        rows={todo.length > SHOWN ? [] : done}
      />
    </>
  );
  return (
    <>
      <FoundGroup {...tasks} heading="Tasks" rows={todo} />
      {hasCalendar ? (
        <FoundEvents
          onEditorClosed={onEditorClosed}
          onShowAll={onShowEvents}
          query={search.trim()}
        >
          {createAndDone}
        </FoundEvents>
      ) : (
        createAndDone
      )}
    </>
  );
}

function FoundEvents({
  children,
  onEditorClosed,
  onShowAll,
  query,
}: {
  children: ReactNode;
  onEditorClosed: (key: string) => void;
  onShowAll: () => void;
  query: string;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const { rows: coming } = useComingRows(today);
  const { error, rows: searched } = useEventSearch(
    query.length < LETTERS_ASKED ? "" : query.slice(0, LETTERS_ASKED),
    today,
    { retry: false }
  );
  const found = eventsFound({ coming, query, searched });
  const events = {
    onShowAll,
    query,
    row: (row: EventRow) => (
      <EventResult
        key={row.key}
        onEditorClosed={onEditorClosed}
        row={row}
        search={query}
        today={today}
      />
    ),
    showAll: "All matching events",
    title: (row: EventRow) => row.item.source.event.summary ?? "",
  };
  return (
    <>
      <FoundGroup {...events} heading="Events" rows={found.coming} />
      {children}
      {error && (
        <p className="text-destructive px-3.5 pt-2 text-xs">
          Some calendars couldn’t be searched: {errorMessage(error)}
        </p>
      )}
      <FoundGroup
        {...events}
        heading="More events"
        rows={found.coming.length > SHOWN ? [] : found.searched}
      />
    </>
  );
}
