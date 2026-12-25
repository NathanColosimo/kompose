/**
 * Loaded into the sandbox's server before any of its code (`node --import`).
 * The server may only connect to this machine, so nothing it does can reach a
 * real service. Every TCP connection Node makes (fetch, http, https, http2,
 * tls, database drivers) goes through `Socket.prototype.connect`.
 */
import net from "node:net";

const THIS_MACHINE = /^(?:localhost|.*\.localhost|127(?:\.\d+){3}|::1)$/u;
const connect = net.Socket.prototype.connect;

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
  // Callers attach their error handler after connect() returns.
  queueMicrotask(() => this.destroy(new Error(message)));
  return this;
} as typeof connect;
