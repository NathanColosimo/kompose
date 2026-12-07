import { implement } from "@orpc/server";
import { Effect } from "effect";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { sendAs, sendMessageAs } from "../../errors";
import { globalRateLimit } from "../../ratelimit";
import { cronometerContract } from "./contract";
import { CronometerService } from "./service";

const os = implement(cronometerContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit);

export const cronometerRouter = os.router({
  connect: os.connect.effect(function* ({ context, errors, input }) {
    yield* CronometerService.use((cronometer) =>
      cronometer.connect(context.user.id, input)
    ).pipe(
      Effect.catchTags({
        CronometerApiError: sendAs(errors.BAD_GATEWAY),
        CronometerSignInError: sendMessageAs(errors.BAD_REQUEST),
      })
    );
    return null;
  }),
});
