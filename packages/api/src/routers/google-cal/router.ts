import type {
  GoogleApiError,
  GoogleCalendarZodError,
} from "@kompose/google-cal/client";
import type { ORPCErrorConstructorMap } from "@orpc/contract";
import { Effect } from "effect";
import { authed } from "../..";
import { sendAs, sendMessageAs } from "../../errors";
import type { LinkedAccountError } from "../../lib/linked-account";
import type { googleErrors, googleEventEditErrors } from "./contract";
import type { NonEditableGoogleEventError } from "./errors";
import {
  createCalendar,
  createEvent,
  deleteCalendar,
  deleteEvent,
  getCalendar,
  getEvent,
  listCalendars,
  listColors,
  listEvents,
  moveEvent,
  restoreEvent,
  updateCalendar,
  updateEvent,
} from "./service";

const os = authed.googleCal;

type GoogleError = GoogleApiError | GoogleCalendarZodError | LinkedAccountError;

/**
 * What the client gets for each failure any procedure can have. A response
 * from Google that doesn't parse stays a defect, so it is a generic 500.
 */
const googleCases = (errors: ORPCErrorConstructorMap<typeof googleErrors>) => ({
  GoogleApiError: sendAs(errors.BAD_GATEWAY),
  GoogleCalendarZodError: Effect.die,
  LinkedAccountError: sendMessageAs(errors.PRECONDITION_FAILED),
});

const sendGoogleErrors =
  (errors: ORPCErrorConstructorMap<typeof googleErrors>) =>
  <A, R>(effect: Effect.Effect<A, GoogleError, R>) =>
    effect.pipe(Effect.catchTags(googleCases(errors)));

/** `sendGoogleErrors` for a change to one event. */
const sendGoogleEventEditErrors =
  (errors: ORPCErrorConstructorMap<typeof googleEventEditErrors>) =>
  <A, R>(
    effect: Effect.Effect<A, GoogleError | NonEditableGoogleEventError, R>
  ) =>
    effect.pipe(
      Effect.catchTags({
        ...googleCases(errors),
        NonEditableGoogleEventError: sendMessageAs(errors.BAD_REQUEST),
      })
    );

export const googleCalRouter = {
  calendars: {
    create: os.calendars.create.effect(function* ({ input, context, errors }) {
      return yield* createCalendar(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
    delete: os.calendars.delete.effect(function* ({ input, context, errors }) {
      return yield* deleteCalendar(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
    get: os.calendars.get.effect(function* ({ input, context, errors }) {
      return yield* getCalendar(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
    list: os.calendars.list.effect(function* ({ input, context, errors }) {
      return yield* listCalendars(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
    update: os.calendars.update.effect(function* ({ input, context, errors }) {
      return yield* updateCalendar(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
  },

  colors: {
    list: os.colors.list.effect(function* ({ input, context, errors }) {
      return yield* listColors(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
  },

  events: {
    create: os.events.create.effect(function* ({ input, context, errors }) {
      return yield* createEvent(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
    delete: os.events.delete.effect(function* ({ input, context, errors }) {
      return yield* deleteEvent(context.user.id, input).pipe(
        sendGoogleEventEditErrors(errors)
      );
    }),
    get: os.events.get.effect(function* ({ input, context, errors }) {
      return yield* getEvent(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
    list: os.events.list.effect(function* ({ input, context, errors }) {
      return yield* listEvents(context.user.id, input).pipe(
        sendGoogleErrors(errors)
      );
    }),
    move: os.events.move.effect(function* ({ input, context, errors }) {
      return yield* moveEvent(context.user.id, input).pipe(
        sendGoogleEventEditErrors(errors)
      );
    }),
    restore: os.events.restore.effect(function* ({ input, context, errors }) {
      return yield* restoreEvent(context.user.id, input).pipe(
        Effect.catchTags({
          GoogleApiError: sendAs(errors.BAD_GATEWAY),
          GoogleEventGoneError: sendAs(errors.GONE),
          LinkedAccountError: sendMessageAs(errors.PRECONDITION_FAILED),
        })
      );
    }),
    update: os.events.update.effect(function* ({ input, context, errors }) {
      return yield* updateEvent(context.user.id, input).pipe(
        sendGoogleEventEditErrors(errors)
      );
    }),
  },
};
