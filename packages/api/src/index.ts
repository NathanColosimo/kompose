import "@orpc/effect/extensions/effect";
import { implement, ORPCError, os } from "@orpc/server";
import type { Context } from "./context";
import { globalRateLimit } from "./ratelimit";
import { appContract } from "./routers/contract";

const base = os.$context<Context>();

const requireAuth = base.middleware(({ context, next }) => {
  if (!context.user?.id) {
    throw new ORPCError("UNAUTHORIZED", { message: "User not found" });
  }

  return next({
    context: {
      user: context.user,
    },
  });
});

/** The app's contract with the request context. `appRouter` hangs each router on it. */
export const app = implement(appContract).$context<Context>();

/**
 * Where every router starts, as `authed.tags` or `authed.tasks`: its handlers
 * get a signed-in user, under the global rate limit.
 */
export const authed = app.use(requireAuth).use(globalRateLimit);
