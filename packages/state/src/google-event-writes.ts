import type {
  DeleteEventInput,
  MoveEventInput,
} from "@kompose/api/routers/google-cal/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { CalendarIdentifier } from "./atoms/visible-calendars";
import type {
  CreateGoogleEventVariables,
  RestoreGoogleEventVariables,
  UpdateGoogleEventInput,
} from "./hooks/use-google-event-mutations";

/** The mutation key of every change to an event. */
export const GOOGLE_EVENT_WRITE_KEY = ["google-event-write"] as const;
export const GOOGLE_EVENT_CREATE_KEY = [
  ...GOOGLE_EVENT_WRITE_KEY,
  "create",
] as const;

type GoogleEventChange =
  DeleteEventInput | MoveEventInput | UpdateGoogleEventInput;

/** A change that waited for a create that failed, which has told the user so. */
export class NeverCreatedError extends Error {}

/** Whether `write` is a change of the event, alone or with its series. */
function isWriteOf(
  write:
    | CreateGoogleEventVariables
    | GoogleEventChange
    | RestoreGoogleEventVariables,
  eventId: string
) {
  if ("removed" in write) {
    return write.removed.some(({ event }) => event.id === eventId);
  }
  return ("eventId" in write ? write.eventId : write.event.id) === eventId;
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
  const writes = queryClient.getMutationCache().findAll({
    mutationKey: GOOGLE_EVENT_WRITE_KEY,
    predicate: ({ state }) =>
      isWriteOf(
        state.variables as Parameters<typeof isWriteOf>[0],
        change.eventId
      ),
  });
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
  if (create && answers[earlier.indexOf(create)]?.status === "rejected") {
    throw new NeverCreatedError();
  }
}
