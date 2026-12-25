/** What one sandbox is called, where it keeps its files and how it is set up. */
import { execFile } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

/** The checkout this file is in. Each checkout has one sandbox. */
export const root = path.resolve(import.meta.dirname, "../../..");

export const name = path
  .basename(root)
  .toLowerCase()
  .replaceAll(/[^a-z0-9]+/gu, "-");

/** Git-ignored. Removed by `sandbox down`. */
const state = path.join(root, ".sandbox");
export const files = {
  port: path.join(state, "port"),
  daemonLog: path.join(state, "daemon.log"),
  serverLog: path.join(state, "server.log"),
  state,
};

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

export const hasPortless = async () =>
  (await portless("--version")) !== undefined;

const alias = (sandbox: string) => `${sandbox}.kompose`;
export const hostname = (sandbox: string) => `${alias(sandbox)}.localhost`;

/** The address of each sandbox Portless knows, by hostname. */
export async function urls() {
  const list = await portless("list", "--json");
  const routes: { hostname: string; url: string }[] = list
    ? JSON.parse(list).routes
    : [];
  return new Map(routes.map((route) => [route.hostname, route.url]));
}

/**
 * The address people and tests use for this checkout's sandbox, which sends
 * them to its daemon on `port`: https://<name>.kompose.localhost with
 * Portless, the daemon itself without.
 */
export async function publicUrl(port: number) {
  // Starts Portless's proxy on 443 without sudo. A proxy that is already
  // running is left as it is. `bun dev` needs .dev, and Portless refuses an
  // app whose list of domains differs from the proxy's, so the root
  // `portless:proxy` script and web's `dev` script name the same two.
  const started = await portless(
    "proxy",
    "start",
    "--unprivileged",
    "--https",
    "--tld",
    "dev",
    "--tld",
    "localhost"
  );
  if (started === undefined) {
    return `http://localhost:${port}`;
  }
  await portless("alias", alias(name), `${port}`, "--tld", "localhost");
  const url = (await urls()).get(hostname(name));
  if (!url) {
    throw new Error(`Portless did not register ${hostname(name)}`);
  }
  return url;
}

/** Delete a sandbox's containers, with their data, and its name. */
export async function remove(sandbox: string) {
  await compose(sandbox, "down", "--volumes");
  if ((await urls()).has(hostname(sandbox))) {
    await portless("alias", "--remove", alias(sandbox));
  }
}

/**
 * Everything the server reads from its environment except the three
 * addresses. None of these is a real credential: the server can't reach a
 * real service (guard.ts).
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
  // The build that ships, so no development-only UI.
  NEXT_PUBLIC_DEPLOYMENT_ENV: "production",
  SPOTIFY_CLIENT_ID: "sandbox-spotify-client",
  SPOTIFY_CLIENT_SECRET: "sandbox-spotify-secret",
  WHOOP_CLIENT_ID: "sandbox-whoop-client",
  WHOOP_CLIENT_SECRET: "sandbox-whoop-secret",
  YOUTUBE_API_KEY: "sandbox-youtube-key",
};

/**
 * The server only reads the database and Redis addresses when it runs, so a
 * build gets fixed ones. Turbo then reuses a build for as long as the code
 * and the sandbox's URL stay the same.
 */
export function buildEnv(url: string) {
  return {
    ...settings,
    DATABASE_URL: "postgres://not-read-by-a-build",
    NEXT_PUBLIC_WEB_URL: url,
    REDIS_URL: "redis://not-read-by-a-build",
  };
}

export function serverEnv(at: {
  databasePort: number;
  redisPort: number;
  url: string;
}) {
  return {
    ...settings,
    // Next skips the checkout's .env files when this is set, so the server
    // gets these values and nothing else. It is Next's own marker for "the
    // .env files are already loaded" (@next/env), not a documented option.
    __NEXT_PROCESSED_ENV: "true",
    DATABASE_URL: `postgres://postgres:sandbox@127.0.0.1:${at.databasePort}/postgres`,
    NEXT_PUBLIC_WEB_URL: at.url,
    NODE_OPTIONS: `--import=${pathToFileURL(path.join(import.meta.dirname, "guard.ts")).href}`,
    REDIS_URL: `redis://127.0.0.1:${at.redisPort}`,
  };
}
