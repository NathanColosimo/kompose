/**
 * A sandbox's one long-lived process, started by `sandbox up`. Every request
 * to the sandbox comes through it, which is how it knows whether the sandbox
 * is in use: it starts the containers and the server when a request needs
 * them, and stops both after half an hour without one. It also runs the
 * sandbox's stand-ins for third parties.
 */
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, openSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import net from "node:net";
import path from "node:path";
import { pipeline } from "node:stream";
import { text } from "node:stream/consumers";
import { setTimeout as wait } from "node:timers/promises";
import { createEmulator, filePersistence } from "emulate";
import { GOOGLE_HOSTS, google } from "./google.ts";
import { leave } from "./job.ts";
import {
  compose,
  composeFile,
  DAEMON_PORT,
  files,
  hasPortless,
  keeper,
  name,
  PROJECT_PREFIX,
  remove,
  root,
  routeTo,
  run,
  STOP_PATH,
  serverEnv,
  url,
} from "./sandbox.ts";
import { signIn } from "./sign-in.ts";

/** `sandbox dev` serves the source with hot reload, `sandbox up` the build. */
const isDev = process.argv[2] === "dev";
const IDLE_MS = 30 * 60 * 1000;
const GOOGLE_SIGN_IN = "https://accounts.google.com";

/**
 * Its accounts and tokens are on file, so a new daemon carries on where the
 * last one stopped, as the database does.
 */
const googleEmulator = await createEmulator({
  persistence: filePersistence(files.google),
  port: 0,
  service: google,
});

let server: { port: number; process: ChildProcess } | undefined;
/** Settles once Portless sends this sandbox's address to this daemon. */
let routed: Promise<void> | undefined;
let lastRequest = Date.now();
let openRequests = 0;

/** Starting and stopping take seconds, so they run one at a time, in order. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(step: () => Promise<T>) {
  const result = turn.then(step);
  turn = result.catch(() => undefined);
  return result;
}

async function hostPort(service: string, containerPort: number) {
  const { stdout } = await compose(name, "port", service, `${containerPort}`);
  return Number(stdout.trim().split(":").at(-1));
}

function freePort() {
  const probe = net.createServer().listen(0, "127.0.0.1");
  return once(probe, "listening").then(() => {
    const { port } = probe.address() as AddressInfo;
    probe.close();
    return port;
  });
}

/** Resolves once the server answers. Until it listens, it refuses connections. */
async function answering(child: ChildProcess, port: number) {
  while (child.exitCode === null && child.signalCode === null) {
    // biome-ignore lint/performance/noAwaitInLoops: one try at a time
    const answer = await fetch(`http://127.0.0.1:${port}/api/auth/ok`).catch(
      () => undefined
    );
    if (answer) {
      return;
    }
    await wait(100);
  }
  throw new Error(`The server stopped while starting. See ${files.serverLog}`);
}

/** Start the containers and the server, unless the server is already up. */
async function wake() {
  if (server) {
    return server.port;
  }
  await routed;
  await compose(name, "--file", composeFile, "up", "--detach", "--wait");
  const env = {
    HOME: process.env.HOME,
    PATH: process.env.PATH,
    ...serverEnv({
      database: await hostPort("postgres", 5432),
      emulators: Object.fromEntries(
        GOOGLE_HOSTS.map((host) => [host, googleEmulator.url])
      ),
      redis: await hostPort("redis", 6379),
    }),
  };
  await run("bun", ["run", "db:migrate"], {
    cwd: path.join(root, "packages/db"),
    env,
  }).catch((error: Error & { stdout: string }) => {
    // drizzle-kit prints why to stdout, which the error's message leaves out.
    throw new Error(`${error.message}\n${error.stdout}`);
  });
  const port = await freePort();
  const log = openSync(files.serverLog, "w");
  const vite = ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1"];
  const program = isDev
    ? [...vite, "--strictPort", "--port", `${port}`]
    : [".output/server/index.mjs"];
  const child = spawn(process.execPath, program, {
    cwd: path.join(root, "apps/web"),
    env: {
      ...env,
      HOST: "127.0.0.1",
      // Nitro's dev server asks for approval of a request that another
      // machine sent, which x-forwarded-for makes of each sign-in here.
      NITRO_DEV_ACCESS_CONTROL: "false",
      PORT: `${port}`,
      SANDBOX_SERVER: "1",
    },
    // The fourth is a channel that closes when the daemon ends, even when
    // it is killed. guard.ts ends the server then: nothing else would.
    stdio: ["ignore", log, log, "ipc"],
  });
  await answering(child, port);
  server = { port, process: child };
  child.once("exit", () => {
    if (server?.process === child) {
      server = undefined;
    }
  });
  return port;
}

async function stopServer() {
  const child = server?.process;
  server = undefined;
  if (child) {
    // Asked to stop, the server first waits for every open request, and a
    // sync stream stays open for minutes. It has nothing to save.
    child.kill("SIGKILL");
    await once(child, "exit");
  }
}

/** Stop the server and the containers. Their data stays. */
const sleep = () =>
  inTurn(async () => {
    await stopServer();
    await compose(name, "stop");
  });

let leaving = false;
/** End this process for good. */
function end() {
  leaving = true;
  return leave(PROJECT_PREFIX + name);
}

const daemon = http.createServer(async (request, response) => {
  if (request.method === "POST" && request.url === STOP_PATH) {
    await inTurn(stopServer);
    // Frees the port for the daemon that `sandbox up` starts next.
    daemon.close();
    // A caller that has already left never gets the answer.
    if (response.destroyed) {
      end();
    }
    response.end(end);
    return;
  }

  // A link that signs a browser in: /__sandbox/sign-in?email=you@example.com
  if (request.url?.startsWith("/__sandbox/sign-in")) {
    const email =
      new URL(request.url, url).searchParams.get("email") ??
      "demo@kompose.test";
    try {
      response
        .writeHead(302, {
          location: "/dashboard",
          "set-cookie": (await signIn(email)).setCookie,
        })
        .end();
    } catch (error) {
      response.writeHead(500, { "content-type": "text/plain" }).end(`${error}`);
    }
    return;
  }

  openRequests += 1;
  response.once("close", () => {
    openRequests -= 1;
    lastRequest = Date.now();
  });
  const port = await inTurn(wake).catch((error: unknown) => {
    response.writeHead(503, { "content-type": "text/plain" }).end(`${error}`);
  });
  // The client may have left while the sandbox woke.
  if (!port || response.destroyed) {
    return;
  }
  // The app sends a browser to Google's sign-in page by a URL in an auth
  // answer. In a sandbox that page is its own Google's.
  const auth = request.url?.startsWith("/api/auth/");
  const upstream = http.request(
    {
      // The server restarts under the daemon, so no kept connections.
      agent: false,
      headers: {
        ...request.headers,
        // An answer to rewrite has to be readable.
        ...(auth && { "accept-encoding": "identity" }),
      },
      host: "127.0.0.1",
      method: request.method,
      // The native app hands the page's address back to the app, which only
      // takes Google's own.
      path: auth
        ? request.url?.replace(
            encodeURIComponent(googleEmulator.url),
            encodeURIComponent(GOOGLE_SIGN_IN)
          )
        : request.url,
      port,
    },
    (answer) => {
      if (auth) {
        const ours = (value: string) =>
          value.replaceAll(GOOGLE_SIGN_IN, googleEmulator.url);
        // Without its old length, the answer goes out in chunks.
        const { "content-length": _, location, ...headers } = answer.headers;
        text(answer).then(
          (body) =>
            response
              .writeHead(answer.statusCode ?? 502, {
                ...headers,
                ...(location && { location: ours(location) }),
              })
              .end(ours(body)),
          () => response.destroy()
        );
        return;
      }
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      // Unlike pipe, this ends the client's response when the server is
      // stopped in the middle of one, as each `sandbox up` does to a stream.
      pipeline(answer, response, () => undefined);
    }
  );
  upstream.once("error", () => response.destroy());
  // A client that leaves, as a sync stream does, ends the server's side too.
  response.once("close", () => upstream.destroy());
  request.pipe(upstream);
});

// Hot reload's WebSocket. An open tab has one all day and asks for a new one
// every second while the server sleeps, so it neither wakes the server nor
// counts as use. Once a request has woken it, the tab reloads itself.
if (isDev) {
  daemon.on("upgrade", (request, socket, head) => {
    if (!server) {
      socket.destroy();
      return;
    }
    const upstream = net.connect(server.port, "127.0.0.1");
    upstream.write(`${request.method} ${request.url} HTTP/1.1\r\n`);
    for (let at = 0; at < request.rawHeaders.length; at += 2) {
      upstream.write(
        `${request.rawHeaders[at]}: ${request.rawHeaders[at + 1]}\r\n`
      );
    }
    upstream.write("\r\n");
    upstream.write(head);
    pipeline(socket, upstream, socket, () => undefined);
  });
}

daemon.listen(hasPortless ? 0 : DAEMON_PORT, "127.0.0.1");
await once(daemon, "listening");
const daemonPort = (daemon.address() as AddressInfo).port;
writeFileSync(
  files.daemon,
  JSON.stringify({ pid: process.pid, port: daemonPort })
);
// A request waits for this, and gets the reason if it fails.
routed = routeTo(daemonPort);
routed.catch(() => undefined);

setInterval(async () => {
  if (!existsSync(root)) {
    // The checkout was deleted without `sandbox down`.
    await inTurn(stopServer);
    await remove(name);
    await end();
  }
  // An `up` after `.sandbox` was deleted starts a second daemon, and the
  // later one's port is on file. The other leaves, or it would stop the
  // containers when idle.
  const onFile = keeper();
  if (onFile?.port !== daemonPort) {
    // With nothing on file, `.sandbox` was deleted and no daemon is left to
    // stop the containers.
    await (onFile ? inTurn(stopServer) : sleep());
    await end();
  }
  if (server && openRequests === 0 && Date.now() - lastRequest > IDLE_MS) {
    sleep();
  }
}, 60_000);

// Sent when the machine shuts down, by a plain `kill`, and by launchd to a
// daemon that asked to end.
process.once("SIGTERM", () =>
  leaving ? process.exit() : sleep().finally(() => process.exit())
);
