import { RPCSerializer } from "@orpc/client";
import { Temporal } from "temporal-polyfill";

/**
 * Per type, room for the dates of nearly 5,000 tasks: at most about 3 MB each,
 * which outlives a sign-out. Past it the store empties and fills again, so a
 * larger account still reads right, only slower.
 */
const MAX_REUSED = 10_000;

/** A Temporal type crosses as its ISO text, marked so the other side turns it back. */
const temporal = <T>(
  type: (abstract new (...args: never[]) => T) & { from: (text: string) => T },
  reuse: boolean
) => {
  // Sharing one value is safe: a Temporal value never changes.
  const reused = new Map<string, T>();
  return {
    condition: (value: unknown) => value instanceof type,
    deserialize: (raw: unknown) => {
      const text = String(raw);
      const known = reused.get(text);
      if (known !== undefined) {
        return known;
      }
      const value = type.from(text);
      if (reuse) {
        if (reused.size >= MAX_REUSED) {
          reused.clear();
        }
        reused.set(text, value);
      }
      return value;
    },
    isTerminal: true,
    serialize: String,
  };
};

/**
 * With `reuse`, a text read before gives the value it gave then. It is for the
 * phone, which reads its whole task list after every change, with a polyfill
 * that is slow there. A server would keep the dates of everyone it serves.
 */
export const createRpcSerializer = ({ reuse }: { reuse: boolean }) =>
  new RPCSerializer({
    handlers: {
      instant: temporal(Temporal.Instant, reuse),
      plainDate: temporal(Temporal.PlainDate, reuse),
      plainTime: temporal(Temporal.PlainTime, reuse),
    },
  });

/**
 * The RPC handler and each app's link are given one of these, so a date or
 * time sent as a Temporal value arrives as one. A caller without it, such as
 * an agent, sends and gets the ISO text.
 */
export const rpcSerializer = createRpcSerializer({ reuse: false });

/**
 * The most calls in one batch, for the RPC handler and the web's link. Only
 * raise it: an open tab keeps the number it loaded with, and a batch over the
 * handler's own fails whole.
 */
export const MAX_BATCH_SIZE = 30;
