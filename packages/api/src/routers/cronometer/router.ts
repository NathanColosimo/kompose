import { Effect } from "effect";
import { authed } from "../..";
import { sendAs, sendMessageAs } from "../../errors";
import { signInRateLimit } from "../../ratelimit";
import { CronometerService } from "./service";

const os = authed.cronometer;

export const cronometerRouter = {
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
