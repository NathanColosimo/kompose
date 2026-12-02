import "@orpc/effect/extensions/effect";
import { ORPCError, os } from "@orpc/server";
import type { Context } from "./context";

const base = os.$context<Context>();

export const requireAuth = base.middleware(({ context, next }) => {
  if (!context.user?.id) {
    throw new ORPCError("UNAUTHORIZED", { message: "User not found" });
  }

  return next({
    context: {
      user: context.user,
    },
  });
});
