/** `bun sandbox <command>`: this checkout's own copy of the whole app. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { start, stop } from "./job.ts";
import {
  address,
  buildEnv,
  compose,
  files,
  keeper,
  name,
  PROJECT_PREFIX,
  remove,
  root,
  run,
  STOP_PATH,
  url,
} from "./sandbox.ts";

/** Stop this checkout's daemon and server, if they run. The data stays. */
async function stopDaemon() {
  const daemon = keeper();
  if (!daemon) {
    return;
  }
  // A daemon that is gone refuses the connection, and another sandbox's
  // daemon that got the same port doesn't know this sandbox's path.
  await fetch(`http://127.0.0.1:${daemon.port}${STOP_PATH}`, {
    method: "POST",
  }).catch(() => undefined);
}

const job = PROJECT_PREFIX + name;

async function startDaemon(...args: string[]) {
  mkdirSync(files.state, { recursive: true });
  // `up` puts its own process on file while it swaps daemons.
  const before = keeper()?.pid;
  await start({
    command: [
      process.execPath,
      path.join(import.meta.dirname, "daemon.ts"),
      ...args,
    ],
    log: files.daemonLog,
    name: job,
  });
  // The daemon puts its port on file once it listens.
  const deadline = Date.now() + 30_000;
  let daemon = keeper();
  while ((!daemon || daemon.pid === before) && Date.now() < deadline) {
    // biome-ignore lint/performance/noAwaitInLoops: one look at a time
    await wait(50);
    daemon = keeper();
  }
  if (!daemon || daemon.pid === before) {
    await stop(job);
    throw new Error(`The daemon didn't start. See ${files.daemonLog}`);
  }
  // Its first answer is the sandbox's, or why the sandbox can't start.
  const answer = await fetch(`http://127.0.0.1:${daemon.port}/api/auth/ok`);
  if (!answer.ok) {
    const problem = await answer.text();
    await stopDaemon();
    await compose(name, "stop").catch(() => undefined);
    throw new Error(problem);
  }
}

/** A new daemon each time, so it runs this checkout's code as it is now. */
async function replaceDaemon(...args: string[]) {
  // Between the two, this command looks after the sandbox, or another
  // checkout's command would take its containers for abandoned.
  const old = keeper();
  if (old) {
    writeFileSync(files.daemon, JSON.stringify({ ...old, pid: process.pid }));
  }
  await stopDaemon();
  await startDaemon(...args);
  console.log(`\nSandbox ready at ${url}`);
  console.log(`Signed in: ${url}/__sandbox/sign-in?email=demo@kompose.test`);
}

/** Every sandbox on this machine that has containers, by name. */
async function sandboxes() {
  const { stdout } = await run("docker", [
    "ps",
    "--all",
    "--filter",
    "label=com.docker.compose.service=postgres",
    "--format",
    '{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}\t{{.State}}',
  ]);
  return stdout
    .split("\n")
    .map((line) => line.split("\t"))
    .filter(([project]) => project?.startsWith(PROJECT_PREFIX))
    .map(([project = "", composeFolder = "", containers = ""]) => ({
      checkout: path.resolve(composeFolder, "../.."),
      // The containers stop when the sandbox has had no request for a while.
      state: containers === "running" ? "awake" : "asleep",
      name: project.slice(PROJECT_PREFIX.length),
    }));
}

/** Whether the process that looks after a checkout's sandbox still runs. */
function isKept(checkout: string) {
  const pid = keeper(checkout)?.pid;
  if (!pid) {
    return false;
  }
  try {
    // Signal 0 sends nothing. It fails when there is no such process.
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Wait for any other `sandbox up` or `down` in this checkout to finish. Two
 * `up` at once start two daemons. On a first start only one of them can
 * create the containers and the tables, and the one that fails stops the
 * containers.
 */
function oneAtATime() {
  // SQLite's lock on a file is the system's, which lets go of it when this
  // process ends, even if it is killed. The file is outside `.sandbox`, which
  // `down` deletes while another command may wait.
  const lock = new DatabaseSync(
    path.join(tmpdir(), `${PROJECT_PREFIX}${name}.lock`),
    { timeout: 100 }
  );
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch {
    console.log("Waiting for another `bun sandbox` command in this checkout.");
    lock.exec("PRAGMA busy_timeout = 2147483647; BEGIN EXCLUSIVE");
  }
  // A connection that nothing refers to is closed, which gives up the lock.
  process.once("exit", () => lock.close());
}

/**
 * Clear away what nothing else will: the sandbox of a checkout that was
 * deleted without `sandbox down`, and the running containers of a sandbox
 * whose daemon was killed, which only that daemon would have put to sleep.
 */
async function tidy() {
  // Another checkout's command may be doing the same right now.
  await Promise.allSettled(
    (await sandboxes()).map(async (sandbox) => {
      if (!existsSync(sandbox.checkout)) {
        await remove(sandbox.name);
      } else if (sandbox.state === "awake" && !isKept(sandbox.checkout)) {
        await compose(sandbox.name, "stop");
      }
    })
  );
}

const commands: Record<string, () => Promise<void>> = {
  /** Build this checkout and serve the build. Run it again after a change. */
  async up() {
    oneAtATime();
    const build = spawnSync(
      path.join(root, "node_modules/.bin/turbo"),
      // A build prints errors for the database and Redis it can't reach.
      ["run", "build", "--filter=web", "--output-logs=errors-only"],
      { cwd: root, env: { ...process.env, ...buildEnv }, stdio: "inherit" }
    );
    if (build.status !== 0) {
      throw new Error("The build failed.");
    }
    await replaceDaemon();
    // `up <command>` runs the command before it gives up its turn, so no
    // other `up` or `down` replaces the server under it, as under the tests.
    const [program, ...args] = process.argv.slice(3);
    if (program) {
      const { error, status } = spawnSync(program, args, { stdio: "inherit" });
      if (error) {
        throw error;
      }
      process.exitCode = status ?? 1;
    }
  },

  /** Serve this checkout's source instead, with hot reload. */
  async dev() {
    oneAtATime();
    await replaceDaemon("dev");
  },

  /** Stop everything and delete this sandbox's data. */
  async down() {
    oneAtATime();
    await stopDaemon();
    // A daemon that no longer answers is still a job.
    await stop(job);
    await remove(name);
    rmSync(files.state, { force: true, recursive: true });
  },

  /** List the sandboxes on this machine. */
  async ls() {
    for (const sandbox of await sandboxes()) {
      // Nothing wakes a sandbox whose daemon is gone, as after a reboot.
      const state = isKept(sandbox.checkout) ? sandbox.state : "stopped";
      console.log(`${state}\t${address(sandbox.name)}\t${sandbox.checkout}`);
    }
  },
};

const command = commands[process.argv[2] ?? ""];
if (!command) {
  console.error(`Usage: bun sandbox <${Object.keys(commands).join(" | ")}>`);
  process.exit(2);
}
try {
  await tidy();
  await command();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
