"use client";

import { fold } from "@kompose/api/lib/text-search";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import type { EventRow } from "@kompose/state/event-search";
import { eventsFound, recentRows } from "@kompose/state/event-search";
import { useEventSearch } from "@kompose/state/hooks/use-event-search";
import { useAtomValue } from "jotai";
import { SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { EventResult, useComingRows } from "./command-bar-search-events";
import { useTaskSearch } from "./command-bar-search-tasks";

/** How many a group lists. One more row opens the page with all. */
const SHOWN = 5;

/** Shorter text finds only the near events. See documents/command-bar.md. */
const LETTERS_ASKED = 3;

interface FoundRow {
  key: string;
  render: () => ReactNode;
}

/**
 * Above the row that creates a task goes only what had the text as typed in
 * its title when typing began, by the titles in `there`. So "call mom" still
 * makes a task when a title has the two words apart, and nothing that loads
 * or changes takes that row's place. Below it, too, what was there comes
 * first. The rest keeps its order, the best match first.
 */
export function aroundCreate<T extends Pick<FoundRow, "key">>(
  rows: T[],
  query: string,
  there: ReadonlyMap<string, string>
) {
  const wanted = fold(query);
  const above = rows.filter(({ key }) =>
    fold(there.get(key) ?? "").includes(wanted)
  );
  const below = new Set([...rows.filter(({ key }) => there.has(key)), ...rows]);
  for (const row of above) {
    below.delete(row);
  }
  return { above, below: [...below] };
}

/** Tasks or events, above and below the row that creates a task. */
function foundGroups({
  heading,
  onShowAll,
  query,
  rows,
  there,
}: {
  heading: string;
  onShowAll: () => void;
  query: string;
  rows: FoundRow[];
  there: ReadonlyMap<string, string>;
}) {
  const { above, below } = aroundCreate(rows, query, there);
  const group = (title: string, found: FoundRow[]) =>
    found.length > 0 && (
      <CommandGroup heading={title}>
        {found.slice(0, SHOWN).map((row) => row.render())}
        {found.length > SHOWN && (
          <CommandItem onSelect={onShowAll} value={`all:${heading}`}>
            <SearchIcon className="text-muted-foreground" />
            All matching {heading.toLowerCase()}
          </CommandItem>
        )}
      </CommandGroup>
    );
  return {
    above: group(heading, above),
    below:
      above.length <= SHOWN &&
      group(
        above.length > 0 ? `More ${heading.toLowerCase()}` : heading,
        below
      ),
  };
}

/** What the text finds, around `children`, the row that creates a task. */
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
  const { done, row, tasks, todo } = useTaskSearch({ search, selectionMode });
  // A done task goes below: typing one again is for making it again. So does
  // one still being saved, whose ID changes once it is.
  const [there] = useState(
    () =>
      new Map(
        tasks
          ?.filter(
            ({ status, userId }) => status !== "done" && userId !== "optimistic"
          )
          .map((task) => [task.id, task.title])
      )
  );
  const groups = foundGroups({
    heading: "Tasks",
    onShowAll: onShowTasks,
    query: search.trim(),
    rows: [...todo, ...done].map((task) => ({
      key: task.id,
      render: () => row(task),
    })),
    there,
  });
  const createAndBelow = (
    <>
      {children}
      {groups.below}
    </>
  );
  return (
    <>
      {groups.above}
      {hasCalendar ? (
        <FoundEvents
          onEditorClosed={onEditorClosed}
          onShowAll={onShowEvents}
          query={search.trim()}
        >
          {createAndBelow}
        </FoundEvents>
      ) : (
        createAndBelow
      )}
    </>
  );
}

const titleOf = ({ item }: EventRow) => item.source.event.summary ?? "";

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
  const { byDay, rows: coming } = useComingRows(today);
  const near = [...coming, ...recentRows(byDay, today)];
  const [there] = useState(
    () => new Map(eventsFound(near, "").map((row) => [row.key, titleOf(row)]))
  );
  const { error, rows: searched } = useEventSearch(
    query.length < LETTERS_ASKED ? "" : query.slice(0, LETTERS_ASKED),
    today,
    byDay,
    { retry: false }
  );
  const events = foundGroups({
    heading: "Events",
    onShowAll,
    query,
    rows: eventsFound([...near, ...searched], query).map((row) => ({
      key: row.key,
      render: () => (
        <EventResult
          key={row.key}
          onEditorClosed={onEditorClosed}
          row={row}
          search={query}
          today={today}
        />
      ),
    })),
    there,
  });
  return (
    <>
      {events.above}
      {children}
      {error && (
        <p className="text-destructive px-3.5 pt-2 text-xs">
          Some calendars couldn’t be searched.
        </p>
      )}
      {events.below}
    </>
  );
}
