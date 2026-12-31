/** What one sandbox is called, where it keeps its files and how it is set up. */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

/** The checkout this file is in. Each checkout has one sandbox. */
export const root = path.resolve(import.meta.dirname, "../../..");

/**
 * Checkouts in different places can share a folder name, so a sandbox's name
 * ends in a hash of the whole path. The folder name is cut to fit, with
 * the hash, in one part of a hostname (63 characters).
 */
const folder = path
  .basename(root)
  .toLowerCase()
  .replaceAll(/[^a-z0-9]+/gu, "-")
  // A name can't start with a dash, as a folder like `.wt` would make it.
  .replace(/^-/u, "")
  .slice(0, 40);
const pathHash = createHash("sha256").update(root).digest("hex").slice(0, 4);
export const name = `${folder}-${pathHash}`;

/** Git-ignored. Removed by `sandbox down`. */
const stateOf = (checkout: string) => path.join(checkout, ".sandbox");
const daemonFile = (checkout: string) =>
  path.join(stateOf(checkout), "daemon.json");
const state = stateOf(root);
export const files = {
  daemon: daemonFile(root),
  daemonLog: path.join(state, "daemon.log"),
  google: path.join(state, "google.json"),
  serverLog: path.join(state, "server.log"),
  state,
};

/**
 * The process that looks after a checkout's sandbox, and the port its daemon
 * listens on. Both are the daemon's, except while `sandbox up` swaps one
 * daemon for the next and puts its own process there.
 */
export function keeper(
  checkout = root
): { pid: number; port: number } | undefined {
  try {
    return JSON.parse(readFileSync(daemonFile(checkout), "utf8"));
  } catch {
    // No sandbox was started in this checkout, or `.sandbox` was deleted.
  }
}

export const run = promisify(execFile);

export const PROJECT_PREFIX = "kompose-sandbox-";

/**
 * `docker compose` for a sandbox's containers. Only `up` needs the Compose
 * file, so the rest still works on a sandbox whose checkout was deleted.
 */
export function compose(sandbox: string, ...args: string[]) {
  return run("docker", [
    "compose",
    "--project-name",
    PROJECT_PREFIX + sandbox,
    ...args,
  ]);
}

export const composeFile = path.join(import.meta.dirname, "../compose.yml");

/**
 * Portless (portless.sh) is the proxy that gives each sandbox its own HTTPS
 * name. Returns nothing where it isn't installed, as in CI.
 */
async function portless(...args: string[]) {
  try {
    const { stdout } = await run("portless", args);
    return stdout;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }
    throw error;
  }
}

const alias = (sandbox: string) => `${sandbox}.kompose`;
const hostname = (sandbox: string) => `${alias(sandbox)}.localhost`;

/**
 * Without Portless the daemon's own port is the sandbox's. It comes from the
 * hash that ends the sandbox's name, so it is the same at every start and
 * known from the name alone. The range is below the ports a system hands out
 * by itself. Two sandboxes on one machine get the same port about once in
 * 20,000 pairs, and the second one's daemon then fails to start.
 */
export const ownPort = (sandbox: string) =>
  10_000 + (Number.parseInt(sandbox.slice(-4), 16) % 20_000);

export const hasPortless = (await portless("--version")) !== undefined;

/**
 * The address people open a sandbox at. Portless's proxy serves HTTPS on port
 * 443. Without it the name still does one job: a browser keeps cookies by
 * host name and ignores the port, so sandboxes that were all `localhost`
 * would sign each other out. Browsers send any `.localhost` name to this
 * machine.
 */
export const address = (sandbox: string) =>
  hasPortless
    ? `https://${hostname(sandbox)}`
    : `http://${hostname(sandbox)}:${ownPort(sandbox)}`;

export const url = address(name);

/** The address of each sandbox Portless knows, by hostname. */
async function urls() {
  const list = await portless("list", "--json");
  const routes: { hostname: string; url: string }[] = list
    ? JSON.parse(list).routes
    : [];
  return new Map(routes.map((route) => [route.hostname, route.url]));
}

/** Send this sandbox's address to its daemon on `port`. */
export async function routeTo(port: number) {
  if (!hasPortless) {
    return;
  }
  // Starts Portless's proxy on 443 without sudo. A proxy that is already
  // running is left as it is. `bun dev` needs .dev, and Portless refuses an
  // app whose list of domains differs from the proxy's, so the root
  // `portless:proxy` script and web's `dev` script name the same two.
  await portless(
    "proxy",
    "start",
    "--unprivileged",
    "--https",
    "--tld",
    "dev",
    "--tld",
    "localhost"
  );
  await portless("alias", alias(name), `${port}`, "--tld", "localhost");
  const served = (await urls()).get(hostname(name));
  if (served !== url) {
    throw new Error(
      `Portless serves this sandbox at ${served}, not ${url}. Its proxy has to listen on port 443 with HTTPS.`
    );
  }
}

/** Delete a sandbox's containers, with their data, and its name. */
export async function remove(sandbox: string) {
  await compose(sandbox, "down", "--volumes");
  if ((await urls()).has(hostname(sandbox))) {
    await portless("alias", "--remove", alias(sandbox));
  }
}

/**
 * What the build and the server read from their environment, besides the
 * database and Redis addresses. None of these is a real credential, and
 * guard.ts is loaded into every Node process of both, so neither can reach a
 * real service or read the checkout's .env files.
 */
const settings = {
  APPLE_APP_BUNDLE_IDENTIFIER: "dev.kompose.sandbox",
  APPLE_CLIENT_ID: "sandbox-apple-client",
  APPLE_CLIENT_SECRET: "sandbox-apple-secret",
  BETTER_AUTH_SECRET_V2: "sandbox-secret-that-signs-nothing-real",
  GOOGLE_CLIENT_ID: "sandbox-google-client",
  GOOGLE_CLIENT_SECRET: "sandbox-google-secret",
  GOOGLE_MAPS_API_KEY: "sandbox-maps-key",
  GOOGLE_WEBHOOK_TOKEN: "sandbox-webhook-token",
  NODE_OPTIONS: `--import=${pathToFileURL(path.join(import.meta.dirname, "guard.ts")).href}`,
  SPOTIFY_CLIENT_ID: "sandbox-spotify-client",
  SPOTIFY_CLIENT_SECRET: "sandbox-spotify-secret",
  WHOOP_CLIENT_ID: "sandbox-whoop-client",
  WHOOP_CLIENT_SECRET: "sandbox-whoop-secret",
  YOUTUBE_API_KEY: "sandbox-youtube-key",
};

/**
 * A build checks that these are set and uses none of them, so it gets values
 * that never change. Turbo then reuses a build for as long as the code stays
 * the same, in every checkout.
 */
export const buildEnv = {
  ...settings,
  DATABASE_URL: "postgres://not-used-by-a-build",
  REDIS_URL: "redis://not-used-by-a-build",
  // CI and some shells set this for type-checks. A sandbox's build checks
  // its variables like the one that ships.
  SKIP_ENV_VALIDATION: "",
  WEB_URL: "https://not-used-by-a-build",
};

export const serverEnv = (at: {
  database: number;
  /** Each emulated third party's address, by the host it stands in for. */
  emulators: Record<string, string>;
  redis: number;
}) => ({
  ...settings,
  DATABASE_URL: `postgres://postgres:sandbox@127.0.0.1:${at.database}/postgres`,
  REDIS_URL: `redis://127.0.0.1:${at.redis}`,
  SANDBOX_EMULATORS: JSON.stringify(at.emulators),
  WEB_URL: url,
});
