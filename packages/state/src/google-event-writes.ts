import type {
  DeleteEventInput,
  MoveEventInput,
} from "@kompose/api/routers/google-cal/contract";
import type { Event } from "@kompose/google-cal/schema";
import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { CalendarIdentifier } from "./atoms/visible-calendars";
import { getGoogleEventWindowsQueryKey } from "./google-calendar-query-keys";
import type { HeldSave } from "./held-save";
import type {
  CreateGoogleEventVariables,
  UpdateGoogleEventInput,
  UpdateGoogleEventVariables,
} from "./hooks/use-google-event-mutations";

/** The mutation key of every change to an event. */
export const GOOGLE_EVENT_WRITE_KEY = ["google-event-write"] as const;
export const GOOGLE_EVENT_CREATE_KEY = [
  ...GOOGLE_EVENT_WRITE_KEY,
  "create",
] as const;

type GoogleEventChange =
  DeleteEventInput | MoveEventInput | UpdateGoogleEventInput;

/**
 * A change that waited for a create that failed, with that failure as its
 * cause. The create has told the user, unless it `isSuperseded`.
 */
export class NeverCreatedError extends Error {}

/** Every write to an event, its create first. */
const writesTo = (queryClient: QueryClient, eventId: string | undefined) =>
  queryClient.getMutationCache().findAll({
    mutationKey: GOOGLE_EVENT_WRITE_KEY,
    predicate: ({ state }) => {
      const write = state.variables as
        | CreateGoogleEventVariables
        | GoogleEventChange;
      return ("eventId" in write ? write.eventId : write.event.id) === eventId;
    },
  });

/** Whether an event couldn't be added. A change to it adds it again. */
export function isNeverCreated(
  queryClient: QueryClient,
  eventId: string | undefined
) {
  const create = writesTo(queryClient, eventId)[0];
  if (
    create?.options.mutationKey !== GOOGLE_EVENT_CREATE_KEY ||
    create.state.status !== "error"
  ) {
    return false;
  }
  // Google may have made it, and only the answer was lost.
  const isListed = queryClient
    .getQueriesData<Event[]>({
      queryKey: getGoogleEventWindowsQueryKey(
        create.state.variables as CreateGoogleEventVariables
      ),
    })
    .some(([, events]) => events?.some(({ id }) => id === eventId));
  return !isListed;
}

export function useIsNeverCreated(eventId: string | undefined) {
  const queryClient = useQueryClient();
  const get = () => isNeverCreated(queryClient, eventId);
  return useSyncExternalStore(
    (onChange) => queryClient.getMutationCache().subscribe(onChange),
    get,
    get
  );
}

/**
 * Whether a failure of `write` is no news: the event was deleted since, or
 * saved again by an editor that says its own failures. That save holds all the
 * words of this one.
 */
export function isSuperseded(
  queryClient: QueryClient,
  write: CreateGoogleEventVariables | UpdateGoogleEventVariables
) {
  const writes = writesTo(queryClient, write.event.id).map(
    ({ state }) => state.variables as HeldSave
  );
  return writes
    .slice(writes.indexOf(write) + 1)
    .some(
      (later) =>
        later.failureMessage === null ||
        !("event" in later || "destinationCalendarId" in later)
    );
}

/** Whether a change to one of the calendar's events is being saved. */
export function isSavingGoogleEvents(
  queryClient: QueryClient,
  { accountId, calendarId }: CalendarIdentifier
) {
  return (
    queryClient.isMutating({
      mutationKey: GOOGLE_EVENT_WRITE_KEY,
      predicate: ({ state }) => {
        const write = state.variables as CalendarIdentifier;
        return write.accountId === accountId && write.calendarId === calendarId;
      },
    }) > 0
  );
}

/**
 * A change waits for the event's earlier ones. Google doesn't have a new
 * event until it answers the create, and two changes sent together can land
 * in either order.
 */
export async function afterEarlierWrites(
  queryClient: QueryClient,
  change: GoogleEventChange
): Promise<void> {
  const writes = writesTo(queryClient, change.eventId);
  const earlier = writes.slice(
    0,
    writes.findIndex(({ state }) => state.variables === change)
  );
  const create = earlier.find(
    ({ options }) => options.mutationKey === GOOGLE_EVENT_CREATE_KEY
  );
  if (create?.state.status === "error") {
    // Google may have made it, and only the answer was lost. Sent again, it's
    // still one event.
    await create.options.mutationFn?.(create.state.variables, {
      client: queryClient,
      meta: undefined,
    });
    queryClient.getMutationCache().remove(create);
  }
  const answers = await Promise.allSettled(
    earlier.map((write) => write.continue())
  );
  const answer = create && answers[earlier.indexOf(create)];
  if (answer?.status === "rejected") {
    throw new NeverCreatedError(undefined, { cause: answer.reason });
  }
}
