"use client";

import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import type { EventRow } from "@kompose/state/event-search";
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

/** How many a group lists. One more row opens the page with all. */
const SHOWN = 5;

/** Shorter text finds only the coming events. See documents/command-bar.md. */
const LETTERS_ASKED = 3;

interface FoundRow {
  key: string;
  render: () => ReactNode;
  title: string;
}

/**
 * Above the row that creates a task goes only what had the text in its title
 * when typing began, by the titles in `there`. So a word that is in some
 * event's notes still makes a task, and nothing that loads or changes takes
 * that row's place. Below it, too, what was there comes first, then titles.
 */
export function aroundCreate<T extends Pick<FoundRow, "key" | "title">>(
  rows: T[],
  query: string,
  there: ReadonlyMap<string, string>
) {
  const wanted = fold(query);
  const hasText = (title = "") => fold(title).includes(wanted);
  const above = rows.filter((row) => hasText(there.get(row.key)));
  const below = new Set([
    ...rows.filter((row) => there.has(row.key)),
    ...rows.filter((row) => hasText(row.title)),
    ...rows,
  ]);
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

const titleOf = ({ item }: EventRow) => item.source.event.summary ?? "";

/** What the text finds, around `children`, the row that creates a task. */
export function Found({
  children,
  onEditorClosed,
  onShowEvents,
  onShowTasks,
  search,
  selectionMode,
}: {
  children: ReactNode;
  onEditorClosed: (key: string) => void;
  onShowEvents: () => void;
  onShowTasks: () => void;
  search: string;
  selectionMode: "desktop-popup" | "local";
}) {
  const query = search.trim();
  const today = useAtomValue(todayPlainDateAtom);
  const { done, row, tasks, todo } = useTaskSearch({ search, selectionMode });
  const { rows: coming } = useComingRows(today);
  const { error, rows: searched } = useEventSearch(
    query.length < LETTERS_ASKED ? "" : query.slice(0, LETTERS_ASKED),
    today,
    { retry: false }
  );
  // A done task goes below: typing one again is for making it again. So does
  // one still being saved, whose ID changes once it is.
  const [there] = useState(
    () =>
      new Map([
        ...(tasks ?? [])
          .filter(
            ({ status, userId }) => status !== "done" && userId !== "optimistic"
          )
          .map((task) => [task.id, task.title] as const),
        ...eventsFound(coming, "").map(
          (event) => [event.key, titleOf(event)] as const
        ),
      ])
  );
  const foundTasks = foundGroups({
    heading: "Tasks",
    onShowAll: onShowTasks,
    query,
    rows: [...todo, ...done].map((task) => ({
      key: task.id,
      render: () => row(task),
      title: task.title,
    })),
    there,
  });
  const foundEvents = foundGroups({
    heading: "Events",
    onShowAll: onShowEvents,
    query,
    rows: eventsFound([...coming, ...searched], query).map((event) => ({
      key: event.key,
      render: () => (
        <EventResult
          key={event.key}
          onEditorClosed={onEditorClosed}
          row={event}
          search={query}
          selectionMode={selectionMode}
          today={today}
        />
      ),
      title: titleOf(event),
    })),
    there,
  });
  return (
    <>
      {foundTasks.above}
      {foundEvents.above}
      {children}
      {foundTasks.below}
      {error && (
        <p className="text-destructive px-3.5 pt-2 text-xs">
          Some calendars couldn’t be searched.
        </p>
      )}
      {foundEvents.below}
    </>
  );
}
