"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { errorMessage } from "@kompose/state/errors";
import { eventsFound } from "@kompose/state/event-search";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { fold } from "@kompose/state/match-parts";
import { useAtomValue } from "jotai";
import { SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { EventResult, useComingRows } from "./command-bar-search-events";
import { useTaskSearch } from "./command-bar-search-tasks";

/** How many of each kind are listed. One more row opens the page with all. */
const SHOWN = 5;

/** Shorter text finds only the coming events. See documents/command-bar.md. */
const LETTERS_ASKED = 3;

/**
 * What was found, by title first, around `children`, the row that creates a
 * task. Above it is what was there when the text last changed. What loads
 * after that goes below, so no row moves under the selection or the pointer.
 */
function Found<T>({
  children,
  found,
  heading,
  keyOf,
  onShowAll,
  query,
  row,
  title,
}: {
  children: ReactNode;
  found: T[];
  heading: string;
  keyOf: (each: T) => string;
  onShowAll: () => void;
  query: string;
  row: (each: T) => ReactNode;
  title: (each: T) => string;
}) {
  const wanted = fold(query);
  const isByNotes = (each: T) => !fold(title(each)).includes(wanted);
  const results = query
    ? found.toSorted((a, b) => Number(isByNotes(a)) - Number(isByNotes(b)))
    : [];

  const [first, setFirst] = useState({ keys: new Set<string>(), query: "" });
  if (first.query !== query) {
    setFirst({ keys: new Set(results.map(keyOf)), query });
  }
  const above = results.filter((each) => first.keys.has(keyOf(each)));
  const below = results.filter((each) => !first.keys.has(keyOf(each)));

  const group = (rows: T[], room: number) =>
    rows.length > 0 && (
      <CommandGroup heading={heading}>
        {rows.slice(0, room).map(row)}
        {rows.length > room && (
          <CommandItem onSelect={onShowAll} value={`all:${heading}`}>
            <SearchIcon className="text-muted-foreground" />
            All matching {heading.toLowerCase()}
          </CommandItem>
        )}
      </CommandGroup>
    );
  return (
    <>
      {group(above, SHOWN)}
      {children}
      {above.length <= SHOWN && group(below, SHOWN - above.length)}
    </>
  );
}

export function FoundTasks({
  children,
  onShowAll,
  search,
  selectionMode,
}: {
  children: ReactNode;
  onShowAll: () => void;
  search: string;
  selectionMode: "desktop-popup" | "local";
}) {
  const { done, row, todo } = useTaskSearch({ search, selectionMode });
  const query = search.trim();
  return (
    <Found
      found={[...todo, ...done]}
      heading="Tasks"
      keyOf={(task) => task.id}
      onShowAll={onShowAll}
      query={query}
      row={row}
      title={(task) => task.title}
    >
      {children}
    </Found>
  );
}

export function FoundEvents({
  children,
  onEditorClosed,
  onShowAll,
  search,
}: {
  children: ReactNode;
  onEditorClosed: () => void;
  onShowAll: () => void;
  search: string;
}) {
  const today = useAtomValue(todayPlainDateAtom);
  const query = search.trim();
  const { rows: coming } = useComingRows(today);
  const { error, rows } = useEventSearch(
    query.length < LETTERS_ASKED ? "" : query.slice(0, LETTERS_ASKED),
    today
  );
  return (
    <Found
      found={eventsFound([...coming, ...rows], query)}
      heading="Events"
      keyOf={(row) => row.key}
      onShowAll={onShowAll}
      query={query}
      row={(row) => (
        <EventResult
          key={row.key}
          onEditorClosed={onEditorClosed}
          row={row}
          search={query}
          today={today}
        />
      )}
      title={(row) => row.item.source.event.summary ?? ""}
    >
      {children}
      {error && (
        <p className="text-destructive px-3.5 pt-2 text-xs">
          Some calendars couldn’t be searched: {errorMessage(error)}
        </p>
      )}
    </Found>
  );
}
