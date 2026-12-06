import { implement } from "@orpc/server";
import { requireAuth } from "../..";
import type { Context } from "../../context";
import { globalRateLimit } from "../../ratelimit";
import { cronometerContract } from "./contract";
import { CronometerService } from "./service";

const os = implement(cronometerContract)
  .$context<Context>()
  .use(requireAuth)
  .use(globalRateLimit);

export const cronometerRouter = os.router({
  connect: os.connect.effect(function* ({ context, input }) {
    yield* CronometerService.use((cronometer) =>
      cronometer.connect(context.user.id, input)
    );
    return null;
  }),
});
