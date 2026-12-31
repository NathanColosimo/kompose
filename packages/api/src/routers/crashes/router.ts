import { Effect } from "effect";
import { authed } from "../..";

export const crashesRouter = {
  report: authed.crashes.report.effect(function* ({ context, input }) {
    // In a span of its own: a log outside an Effect span never reaches Axiom.
    yield* Effect.logError("APP_CRASH", {
      ...input,
      userAgent: context.headers?.get("user-agent"),
      userId: context.user.id,
    }).pipe(Effect.withSpan("APP_CRASH"));
  }),
};
