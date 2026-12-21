import { RPCSerializer } from "@orpc/client";
import { Temporal } from "temporal-polyfill";

/** A Temporal type crosses as its ISO text, marked so the other side turns it back. */
const temporal = <T>(
  type: (abstract new (...args: never[]) => T) & { from: (text: string) => T }
) => ({
  condition: (value: unknown) => value instanceof type,
  deserialize: (text: unknown) => type.from(String(text)),
  isTerminal: true,
  serialize: String,
});

/**
 * The RPC handler and each app's link share this, so a date or time sent as
 * a Temporal value arrives as one. A caller without it, such as an agent,
 * sends and gets the ISO text.
 */
export const rpcSerializer = new RPCSerializer({
  handlers: {
    instant: temporal(Temporal.Instant),
    plainDate: temporal(Temporal.PlainDate),
    plainTime: temporal(Temporal.PlainTime),
  },
});
