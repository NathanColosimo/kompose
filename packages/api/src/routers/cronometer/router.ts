import { Effect } from "effect";
import { authed } from "../..";
import { sendAs, sendMessageAs } from "../../errors";
import { signInRateLimit } from "../../ratelimit";
import { CronometerService } from "./service";

const os = authed.cronometer;

export const cronometerRouter = {
  // oxlint-disable-next-line typescript/no-unsafe-argument -- oRPC types a limiter's output `any`
  connect: os.connect.use(signInRateLimit).effect(function* ({
    context,
    errors,
    input,
  }) {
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
};
