/**
 * Loaded into every Node process of a sandbox's build and server, before
 * their own code. It keeps both away from everything real: no connection
 * leaves this machine, and the checkout's .env files are not read.
 */
import net from "node:net";

// Next's own marker for "the .env files are already loaded" (@next/env), so
// it skips them. It is not a documented option: check it when upgrading Next.
process.env.__NEXT_PROCESSED_ENV = "true";

// The server goes when its daemon does. See where daemon.ts starts it.
if (process.env.SANDBOX_SERVER) {
  process.once("disconnect", () => process.exit());
}

const THIS_MACHINE = /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|::1)$/u;

const connect = net.Socket.prototype.connect;

// Every outbound connection goes through here, whichever API opened it:
// fetch, node:http and node:https, a database driver.
net.Socket.prototype.connect = function guarded(
  this: net.Socket,
  ...args: unknown[]
) {
  // net.connect() passes its arguments on as one [options, callback] array.
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const target: { host?: string; path?: string } =
    typeof first === "object" && first !== null
      ? first
      : { host: typeof args[1] === "string" ? args[1] : undefined };
  // A path is a Unix socket. No host means localhost.
  const host = target.path ? "localhost" : (target.host ?? "localhost");
  if (THIS_MACHINE.test(host)) {
    return connect.apply(this, args as Parameters<typeof connect>);
  }
  const message = `sandbox: outbound connection to ${host} blocked`;
  console.error(message);
  queueMicrotask(() => this.destroy(new Error(message)));
  return this;
} as typeof connect;
