import { AGENDA_PAGE_DAYS, agendaRows } from "@kompose/state/agenda-rows";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useLayoutEffect, useRef, useState } from "react";
import { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import {
  agendaTopAtom,
  scrollToNowRequestedAtom,
} from "@/state/calendar-navigation";
import { CalendarListRow, useCalendarItems } from "./calendar-list";

export function Agenda({ start }: { start: Temporal.PlainDate }) {
  const today = useAtomValue(todayPlainDateAtom);
  const setTop = useSetAtom(agendaTopAtom);
  const [later, setLater] = useState(AGENDA_PAGE_DAYS);
  const { items, loading, error } = useCalendarItems(
    start,
    start.add({ days: later - 1 })
  );
  // Keep the previous page in place until the next month has loaded.
  const rows = agendaRows({
    start,
    today,
    items,
    earlier: 0,
    later: loading ? later - AGENDA_PAGE_DAYS : later,
  });
  const list = useRef<HTMLDivElement>(null);
  const [reset, setReset] = useAtom(scrollToNowRequestedAtom);
  useLayoutEffect(() => {
    if (reset && list.current) {
      list.current.scrollTop = 0;
      setLater(AGENDA_PAGE_DAYS);
      setReset(false);
    }
  }, [reset, setReset]);
  function loadMore() {
    setLater(later + AGENDA_PAGE_DAYS);
  }
  return (
    <div
      className="h-full overflow-y-auto px-3 pb-4"
      onScroll={({ currentTarget: node }) => {
        const top = node.getBoundingClientRect().top;
        for (const section of node.querySelectorAll<HTMLElement>(
          "[data-day]"
        )) {
          if (
            section.getBoundingClientRect().bottom > top &&
            section.dataset.day
          ) {
            const day = Temporal.PlainDate.from(section.dataset.day);
            setTop((prev) => (prev?.equals(day) ? prev : day));
            break;
          }
        }
        if (
          !loading &&
          node.scrollTop > 0 &&
          node.scrollHeight - node.scrollTop - node.clientHeight < 80
        ) {
          loadMore();
        }
      }}
      ref={list}
    >
      {Array.from(
        Map.groupBy(rows, (row) => row.day.toString()),
        ([date, group]) => (
          <section data-day={date} key={date}>
            {group.map((row) => {
              if (row.type === "day") {
                return (
                  <h2
                    className="bg-background sticky top-0 z-10 border-b px-3 py-2 text-sm font-medium"
                    key={row.key}
                  >
                    {row.day.toLocaleString(undefined, { dateStyle: "full" })}
                    {row.isEmpty ? (
                      <span className="text-muted-foreground ml-3 font-normal">
                        Nothing planned
                      </span>
                    ) : null}
                  </h2>
                );
              }
              if (row.type === "gap") {
                return (
                  <p
                    className="text-muted-foreground px-3 py-3 text-sm"
                    key={row.key}
                  >
                    {row.day.toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                    {row.last.equals(row.day)
                      ? null
                      : ` – ${row.last.toLocaleString(undefined, { month: "short", day: "numeric" })}`}{" "}
                    · Nothing planned
                  </p>
                );
              }
              return <CalendarListRow key={row.key} row={row} />;
            })}
          </section>
        )
      )}
      {error ? (
        <p className="text-destructive p-3 text-sm" role="alert">
          Some items couldn’t be loaded.
        </p>
      ) : null}
      <Button
        className="mx-auto mt-3 flex"
        disabled={loading}
        onClick={loadMore}
        variant="outline"
      >
        {loading ? "Loading…" : "Show later days"}
      </Button>
    </div>
  );
}
