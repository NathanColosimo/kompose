import { asyncIteratorObject, oc } from "@orpc/contract";
import { z } from "zod";
import { syncEventSchema } from "../../realtime/events";

export type { SyncEvent } from "../../realtime/events";

const stream = z.object({ streamId: z.uuid() });

export const syncContract = {
  /** Ends a stream whose client left. */
  close: oc.input(stream),
  events: oc
    // Phones with an older app send no ID.
    .input(stream.partial().optional())
    .output(asyncIteratorObject(syncEventSchema)),
};
