"use client";

import type { MoveEventInput } from "@kompose/api/routers/google-cal/contract";
import type { QueryClient } from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useStore } from "jotai";
import { uuidv7 } from "uuidv7";
import { offerUndoStepAtom } from "../atoms/undo";
import type { StateConfig } from "../config";
import { useStateConfig } from "../config";
import { invalidateGoogleEventQueries } from "../google-calendar-query-keys";
import {
  afterEarlierWrites,
  GOOGLE_EVENT_WRITE_KEY,
  NeverCreatedError,
} from "../google-event-writes";
import type { HeldSave } from "../held-save";
import { HELD_WRITE_NETWORK_MODE, reportHeldSaveFailure } from "../held-save";
import { lastingStep } from "../undo";

export function useMoveGoogleEventMutation() {
  const store = useStore();
  return useMutation({
    ...moveGoogleEventMutationOptions(useQueryClient(), useStateConfig()),
    onSuccess: ({ summary }) => {
      store.set(offerUndoStepAtom, lastingStep(uuidv7(), summary));
    },
  });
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
    mutationKey: GOOGLE_EVENT_WRITE_KEY,
    networkMode: HELD_WRITE_NETWORK_MODE,
    mutationFn: async (variables: MoveEventInput & HeldSave) => {
      const { failureMessage: _failureMessage, ...input } = variables;
      await afterEarlierWrites(queryClient, variables);
      return await orpc.googleCal.events.move(input);
    },
    onError: (err: Error, variables: MoveEventInput & HeldSave) => {
      if (!(err instanceof NeverCreatedError)) {
        reportHeldSaveFailure(notifyError, err, variables);
      }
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
