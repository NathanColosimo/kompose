/**
 * A sandbox's one long-lived process, from `sandbox up` to `sandbox down`.
 * Every request to the sandbox comes through it, which is how it knows whether
 * the sandbox is in use: it starts the containers and the server when a
 * request needs them, and stops both after half an hour without one.
 */
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, openSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import net from "node:net";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  compose,
  composeFile,
  files,
  hasPortless,
  name,
  publicUrl,
  remove,
  root,
  run,
  serverEnv,
} from "./sandbox.ts";

const IDLE_MS = 30 * 60 * 1000;

/** Set by the first `sandbox up`. The build has this address in it. */
let url: string | undefined;
let server: { port: number; process: ChildProcess } | undefined;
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
  while (child.exitCode === null) {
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
  if (!url) {
    throw new Error("This sandbox has no build yet. Run `bun sandbox up`.");
  }
  await compose(name, "--file", composeFile, "up", "--detach", "--wait");
  const env = {
    HOME: process.env.HOME,
    PATH: process.env.PATH,
    ...serverEnv({
      databasePort: await hostPort("postgres", 5432),
      redisPort: await hostPort("redis", 6379),
      url,
    }),
  };
  await run("bun", ["run", "db:migrate"], {
    cwd: path.join(root, "packages/db"),
    env,
  });
  const port = await freePort();
  const log = openSync(files.serverLog, "w");
  const child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--port",
      `${port}`,
      "--hostname",
      "127.0.0.1",
    ],
    { cwd: path.join(root, "apps/web"), env, stdio: ["ignore", log, log] }
  );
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
    child.kill();
    await once(child, "exit");
  }
}

/** Stop and delete everything this sandbox runs. The daemon exits next. */
async function cleanUp() {
  await inTurn(async () => {
    await stopServer();
    await remove(name);
  });
  rmSync(files.port, { force: true });
}

const exit = () => cleanUp().then(() => process.exit());

const daemon = http.createServer(async (request, response) => {
  const fail = (status: number, error: unknown) =>
    response
      .writeHead(status, { "content-type": "text/plain" })
      .end(`${error}`);

  if (request.method === "POST" && request.url?.startsWith("/__sandbox/")) {
    try {
      switch (request.url) {
        // Before a build, which needs the address.
        case "/__sandbox/route":
          url = await publicUrl((daemon.address() as AddressInfo).port);
          response.end(url);
          return;
        // After a build, to serve it.
        case "/__sandbox/restart":
          await inTurn(async () => {
            await stopServer();
            await wake();
          });
          response.end();
          return;
        case "/__sandbox/down":
          await cleanUp();
          response.end(() => process.exit());
          return;
        default:
          fail(404, `No ${request.url}`);
          return;
      }
    } catch (error) {
      fail(500, error);
      return;
    }
  }

  openRequests += 1;
  response.once("close", () => {
    openRequests -= 1;
    lastRequest = Date.now();
  });
  const port = await inTurn(wake).catch((error: unknown) => {
    fail(503, error);
  });
  if (!port) {
    return;
  }
  const upstream = http.request(
    {
      // The server restarts under the daemon, so no kept connections.
      agent: false,
      headers: request.headers,
      host: "127.0.0.1",
      method: request.method,
      path: request.url,
      port,
    },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    }
  );
  upstream.once("error", () => response.destroy());
  // A client that leaves, as a sync stream does, ends the server's side too.
  response.once("close", () => upstream.destroy());
  request.pipe(upstream);
});

// Without Portless the daemon's own address is the sandbox's. That address is
// in the build, and CI only reuses a build if it never changes.
daemon.listen((await hasPortless()) ? 0 : 4747, "127.0.0.1", () => {
  writeFileSync(files.port, `${(daemon.address() as AddressInfo).port}`);
  // Tells the `sandbox up` that started this daemon it can go on.
  process.send?.("listening");
});

setInterval(() => {
  if (!existsSync(root)) {
    exit();
    return;
  }
  const idle = openRequests === 0 && Date.now() - lastRequest > IDLE_MS;
  if (server && idle) {
    inTurn(async () => {
      await stopServer();
      await compose(name, "stop");
    });
  }
}, 60_000);

process.once("SIGTERM", exit);
process.once("SIGINT", exit);
