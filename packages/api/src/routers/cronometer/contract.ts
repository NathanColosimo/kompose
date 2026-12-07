import { oc } from "@orpc/contract";
import { z } from "zod";

export const cronometerContract = {
  /**
   * Signs in to Cronometer with the user's own email and password, and
   * connects the plugin. Connecting again signs the stored connection in
   * again, which is how a connection that lost access is reconnected.
   */
  connect: oc
    .errors({
      BAD_GATEWAY: { message: "Cronometer request failed. Try again." },
      BAD_REQUEST: {},
    })
    .input(z.object({ email: z.email(), password: z.string().min(1) }))
    .output(z.null()),
};
