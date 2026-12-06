import { implement } from "@orpc/server";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { globalRateLimit } from "../../ratelimit";
import { googleCalContract } from "./contract";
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
  updateCalendar,
  updateEvent,
} from "./service";

const os = implement(googleCalContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit);

export const googleCalRouter = os.router({
  calendars: {
    create: os.calendars.create.effect(function* ({ input, context }) {
      return yield* createCalendar(context.user.id, input);
    }),
    delete: os.calendars.delete.effect(function* ({ input, context }) {
      return yield* deleteCalendar(context.user.id, input);
    }),
    get: os.calendars.get.effect(function* ({ input, context }) {
      return yield* getCalendar(context.user.id, input);
    }),
    list: os.calendars.list.effect(function* ({ input, context }) {
      return yield* listCalendars(context.user.id, input);
    }),
    update: os.calendars.update.effect(function* ({ input, context }) {
      return yield* updateCalendar(context.user.id, input);
    }),
  },

  colors: {
    list: os.colors.list.effect(function* ({ input, context }) {
      return yield* listColors(context.user.id, input);
    }),
  },

  events: {
    create: os.events.create.effect(function* ({ input, context }) {
      return yield* createEvent(context.user.id, input);
    }),
    delete: os.events.delete.effect(function* ({ input, context }) {
      return yield* deleteEvent(context.user.id, input);
    }),
    get: os.events.get.effect(function* ({ input, context }) {
      return yield* getEvent(context.user.id, input);
    }),
    list: os.events.list.effect(function* ({ input, context }) {
      return yield* listEvents(context.user.id, input);
    }),
    move: os.events.move.effect(function* ({ input, context }) {
      return yield* moveEvent(context.user.id, input);
    }),
    update: os.events.update.effect(function* ({ input, context }) {
      return yield* updateEvent(context.user.id, input);
    }),
  },
});
