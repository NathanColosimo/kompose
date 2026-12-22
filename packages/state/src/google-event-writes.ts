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

/** A change to an event that couldn't be added. The create's failure says it. */
export class NeverCreatedError extends Error {}

/** An event's last create, if it's new, and the changes to it since. */
function writesTo(queryClient: QueryClient, eventId: string | undefined) {
  const writes = queryClient.getMutationCache().findAll({
    mutationKey: GOOGLE_EVENT_WRITE_KEY,
    predicate: ({ state }) => {
      const write = state.variables as
        | CreateGoogleEventVariables
        | GoogleEventChange;
      return ("eventId" in write ? write.eventId : write.event.id) === eventId;
    },
  });
  const made = writes.findLastIndex(
    ({ options }) => options.mutationKey === GOOGLE_EVENT_CREATE_KEY
  );
  return { changes: writes.slice(made + 1), create: writes[made] };
}

/**
 * A new event's create with what was changed in it since: the same one when
 * nothing was, and null once it's deleted.
 */
export function newestCreate(
  queryClient: QueryClient,
  create: CreateGoogleEventVariables
): CreateGoogleEventVariables | null {
  const later = writesTo(queryClient, create.event.id).changes.map(
    ({ state }) =>
      state.variables as Pick<
        Partial<UpdateGoogleEventVariables>,
        "destinationCalendarId" | "event"
      >
  );
  if (later.length === 0) {
    return create;
  }
  if (later.some((change) => !(change.destinationCalendarId || change.event))) {
    return null;
  }
  return {
    ...create,
    calendarId:
      later.findLast((change) => change.destinationCalendarId)
        ?.destinationCalendarId ?? create.calendarId,
    event: Object.assign({}, create.event, ...later.map(({ event }) => event)),
  };
}

/** Whether an event couldn't be added. */
function isNeverCreated(queryClient: QueryClient, eventId: string | undefined) {
  const { create } = writesTo(queryClient, eventId);
  return (
    create?.state.status === "error" &&
    // Listed, Google made it, and only the answer was lost.
    !queryClient
      .getQueriesData<Event[]>({
        queryKey: getGoogleEventWindowsQueryKey(
          create.state.variables as CreateGoogleEventVariables
        ),
      })
      .some(([, events]) => events?.some(({ id }) => id === eventId))
  );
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
  const { changes, create } = writesTo(queryClient, change.eventId);
  if (create && isNeverCreated(queryClient, change.eventId)) {
    if (!("event" in change || "destinationCalendarId" in change)) {
      throw new NeverCreatedError();
    }
    // Google may have made it, and only the answer was lost. Sent again, it's
    // still one event.
    await create.options.mutationFn?.(create.state.variables, {
      client: queryClient,
      meta: undefined,
    });
    queryClient.getMutationCache().remove(create);
  } else if (create?.state.status === "pending") {
    await create.continue().catch((cause) => {
      throw new NeverCreatedError(undefined, { cause });
    });
  }
  await Promise.allSettled(
    changes
      .slice(
        0,
        changes.findIndex(({ state }) => state.variables === change)
      )
      .map((write) => write.continue())
  );
}
