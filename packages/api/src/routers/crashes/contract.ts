import { oc } from "@orpc/contract";
import { z } from "zod";

export const crashesContract = {
  /** Logs a crash that a window showed its crash screen for. */
  report: oc.input(
    z.object({
      componentStack: z.string().nullish(),
      error: z.string(),
      path: z.string(),
      stack: z.string().optional(),
    })
  ),
};
