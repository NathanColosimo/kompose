"use client";

import type { MoveEventInput } from "@kompose/api/routers/google-cal/contract";
import type { QueryClient } from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import { invalidateGoogleEventQueries } from "../google-calendar-query-keys";
import type { HeldSave } from "../held-save";
import { HELD_WRITE_NETWORK_MODE, reportHeldSaveFailure } from "../held-save";

export function useMoveGoogleEventMutation() {
  return useMutation(
    moveGoogleEventMutationOptions(useQueryClient(), useStateConfig())
  );
}

/**
 * A calendar move. Nothing changes in the cache before the server answers;
 * either way, both calendars' events and series are refetched. A failure
 * is reported through the app's error toast.
 */
export function moveGoogleEventMutationOptions(
  queryClient: QueryClient,
  { notifyError, orpc }: Pick<StateConfig, "notifyError" | "orpc">
) {
  return {
    networkMode: HELD_WRITE_NETWORK_MODE,
    mutationFn: async ({
      failureMessage: _failureMessage,
      ...variables
    }: MoveEventInput & HeldSave) => orpc.googleCal.events.move(variables),
    onError: (err: Error, variables: MoveEventInput & HeldSave) => {
      reportHeldSaveFailure(notifyError, err, variables);
    },
    onSettled: (
      _data: unknown,
      _error: Error | null,
      variables: MoveEventInput & HeldSave
    ) => {
      invalidateGoogleEventQueries(queryClient, [
        { accountId: variables.accountId, calendarId: variables.calendarId },
        {
          accountId: variables.accountId,
          calendarId: variables.destinationCalendarId,
        },
      ]);
    },
  };
}
