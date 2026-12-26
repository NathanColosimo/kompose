import { expect, test } from "bun:test";
import { sleepSegmentsByDay } from "@kompose/state/day-items";
import { renderToStaticMarkup } from "react-dom/server";
import { Temporal } from "temporal-polyfill";
import { PIXELS_PER_HOUR } from "../constants";
import { SleepBand } from "./sleep-band";

const BAND = /height:(?<height>-?[\d.]+)px;top:(?<top>[\d.]+)px/gu;

/** The hours each day's bands cover, such as "22–24", by day. */
function hoursDrawn(timeZone: string, startAt: string, endAt: string) {
  const byDay = sleepSegmentsByDay(
    [
      {
        date: Temporal.PlainDate.from(endAt.slice(0, 10)),
        details: { asleepMinutes: null, nap: false },
        endAt: Temporal.Instant.from(endAt),
        id: "sleep",
        kind: "sleep",
        pluginId: "whoop",
        startAt: Temporal.Instant.from(startAt),
        title: null,
      },
    ],
    timeZone
  );
  return Object.fromEntries(
    [...byDay].map(([day, sleeps]) => {
      const html = renderToStaticMarkup(
        sleeps.map((sleep) => <SleepBand key={sleep.id} sleep={sleep} />)
      );
      return [
        day,
        [...html.matchAll(BAND)].map(({ groups }) => {
          const from = Number(groups?.top) / PIXELS_PER_HOUR;
          return `${from}–${from + Number(groups?.height) / PIXELS_PER_HOUR}`;
        }),
      ];
    })
  );
}

test("the evenings around a midnight that clocks skip show their sleep", () => {
  // Chile goes from 23:59 on September 5 to 01:00 on September 6.
  expect(
    hoursDrawn(
      "America/Santiago",
      "2026-09-05T22:00:00-04:00",
      "2026-09-06T07:00:00-03:00"
    )
  ).toEqual({ "2026-09-05": ["22–24"], "2026-09-06": ["1–7"] });
  expect(
    hoursDrawn(
      "America/Santiago",
      "2026-09-06T23:00:00-03:00",
      "2026-09-07T07:00:00-03:00"
    )
  ).toEqual({ "2026-09-06": ["23–24"], "2026-09-07": ["0–7"] });
});

test("waking seconds after midnight doesn't fill the next day", () => {
  expect(
    hoursDrawn(
      "America/New_York",
      "2026-12-01T21:00:00-05:00",
      "2026-12-02T00:00:30-05:00"
    )
  ).toEqual({ "2026-12-01": ["21–24"], "2026-12-02": [] });
});

test("a nap that ends, by the clock, before it started isn't drawn", () => {
  expect(
    hoursDrawn(
      "America/New_York",
      "2026-11-01T01:57:00-04:00",
      "2026-11-01T01:38:00-05:00"
    )
  ).toEqual({ "2026-11-01": [] });
});
