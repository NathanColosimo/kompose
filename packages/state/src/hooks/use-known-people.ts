import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "jotai";
import { useState } from "react";
import {
  googleAccountsDataAtom,
  resolvedVisibleCalendarIdsAtom,
} from "../atoms/google-data";
import { getGoogleEventsByCalendarQueryKey } from "../google-calendar-query-keys";
import { fold } from "../match-parts";

/**
 * Who else is in `events`, those met most often first: names by address in
 * lower case. Google often leaves the name out.
 */
export function knownPeople(
  events: Pick<GoogleEvent, "attendees" | "organizer">[],
  ownEmails: string[]
) {
  const met = new Map<string, { name?: string; times: number }>();
  for (const { attendees = [], organizer = {} } of events) {
    for (const { displayName, email = "", self } of [organizer, ...attendees]) {
      const key = email.toLowerCase();
      // `self` is whose calendar it is. Rooms and calendars are Google's.
      if (key && !self && !key.endsWith("calendar.google.com")) {
        const { name = displayName, times } = met.get(key) ?? { times: 0 };
        met.set(key, { name, times: times + 1 });
      }
    }
  }
  return new Map(
    [...met]
      .filter(([email]) => !ownEmails.includes(email))
      .sort(([, a], [, b]) => b.times - a.times)
      .map(([email, { name }]) => [email, name])
  );
}

const BETWEEN_WORDS = /[^\p{L}\p{M}\p{N}]+/gu;
// Begins with a space, so that a match is at the start of a word.
const words = (text: string) => ` ${fold(text).replace(BETWEEN_WORDS, " ")}`;

/** Those with a word in their name or before the @ that starts as typed. */
export function findPeople(
  known: Map<string, string | undefined>,
  typed: string
) {
  return [...known].filter(
    ([email, name = ""]) =>
      typed.trim() &&
      (email.startsWith(typed.trim().toLowerCase()) ||
        words(`${email.split("@")[0]} ${name}`).includes(words(typed.trim())))
  );
}

/** Read only when asked: a name mustn't come up in a row by itself. */
export function useKnownPeople() {
  const queryClient = useQueryClient();
  const store = useStore();
  const read = () =>
    knownPeople(
      store
        .get(resolvedVisibleCalendarIdsAtom)
        .map(getGoogleEventsByCalendarQueryKey)
        .flatMap((queryKey) =>
          queryClient.getQueriesData<GoogleEvent[]>({ queryKey })
        )
        .flatMap(([, events]) => events ?? []),
      store.get(googleAccountsDataAtom).map(({ email }) => email.toLowerCase())
    );
  const [known, setKnown] = useState(read);
  return { known, readAgain: () => setKnown(read()) };
}
