/**
 * Loaded into every Node process of a sandbox's build and server, before
 * their own code. It keeps both away from everything real: no connection
 * leaves this machine, and the checkout's .env files are not read.
 */
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import path from "node:path";

// Nitro copies every value in the checkout's .env files into the environment
// of a build and of `vite dev`, and Vite puts the VITE_ ones in the browser's
// code. Neither has a setting for it that can be given from outside. Both look
// for each file with statSync first, so to them there is none.
const { statSync } = fs;
fs.statSync = ((file, options) =>
  path.basename(`${file}`).startsWith(".env")
    ? undefined
    : statSync(file, options)) as typeof statSync;
// For code that imported the function by name.
syncBuiltinESMExports();

// The server goes when its daemon does. See where daemon.ts starts it.
if (process.env.SANDBOX_SERVER) {
  process.once("disconnect", () => process.exit());
}

// The server's calls to a third party go to the sandbox's emulator of it
// instead, by host. That covers fetch, which is what calls them. Anything
// else is refused below, as every call from a build is.
const emulators: Record<string, string> = JSON.parse(
  process.env.SANDBOX_EMULATORS ?? "{}"
);
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  // An address that can't be read is left for the real fetch to refuse.
  const url = URL.parse(input instanceof Request ? input.url : input);
  const emulator = url && emulators[url.host];
  if (!emulator) {
    return realFetch(input, init);
  }
  const target = emulator + url.pathname + url.search;
  return realFetch(
    input instanceof Request ? new Request(target, input) : target,
    init
  );
};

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
