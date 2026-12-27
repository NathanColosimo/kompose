/** `bun sandbox <command>`: this checkout's own copy of the whole app. */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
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

async function startDaemon() {
  mkdirSync(files.state, { recursive: true });
  const log = openSync(files.daemonLog, "a");
  const daemon = spawn(
    process.execPath,
    [path.join(import.meta.dirname, "daemon.ts")],
    { detached: true, stdio: ["ignore", log, log, "ipc"] }
  );
  // One message: nothing once the sandbox answers, or why it can't start.
  const [problem] = await Promise.race([
    once(daemon, "message"),
    once(daemon, "exit").then(() => [
      `The daemon stopped. See ${files.daemonLog}`,
    ]),
  ]);
  if (problem) {
    throw new Error(problem);
  }
  daemon.disconnect();
  daemon.unref();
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

function runs(pid: number) {
  try {
    // Signal 0 sends nothing. It fails when there is no such process.
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Whether the process that looks after a checkout's sandbox still runs. */
function isKept(checkout: string) {
  const pid = keeper(checkout)?.pid;
  return pid !== undefined && runs(pid);
}

/**
 * Wait for any other `sandbox up` in this checkout to finish. Two at once
 * start two daemons. On a first start only one of them can create the
 * containers and the tables, and the one that fails stops the containers.
 */
async function oneAtATime() {
  let said = false;
  while (true) {
    try {
      mkdirSync(files.state, { recursive: true });
      // Fails when the file is there.
      writeFileSync(files.up, `${process.pid}`, { flag: "wx" });
      break;
    } catch {
      // Another `up` has it, or one that was killed left it behind.
    }
    let other = 0;
    try {
      other = Number(readFileSync(files.up, "utf8"));
    } catch {
      // That `up` finished just now.
    }
    if (other && !runs(other)) {
      rmSync(files.up, { force: true });
      continue;
    }
    if (!said) {
      console.log("Waiting for another `bun sandbox up` in this checkout.");
      said = true;
    }
    // biome-ignore lint/performance/noAwaitInLoops: one look at a time
    await wait(250);
  }
  process.once("exit", () => rmSync(files.up, { force: true }));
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
    await oneAtATime();
    const build = spawnSync(
      path.join(root, "node_modules/.bin/turbo"),
      // A build prints errors for the database and Redis it can't reach.
      ["run", "build", "--filter=web", "--output-logs=errors-only"],
      { cwd: root, env: { ...process.env, ...buildEnv }, stdio: "inherit" }
    );
    if (build.status !== 0) {
      throw new Error("The build failed.");
    }
    // A new daemon each time, so it runs this checkout's code as it is now.
    // Between the two, this command looks after the sandbox, or another
    // checkout's command would take its containers for abandoned.
    const old = keeper();
    if (old) {
      writeFileSync(files.daemon, JSON.stringify({ ...old, pid: process.pid }));
    }
    await stopDaemon();
    await startDaemon();
    console.log(`\nSandbox ready at ${url}`);
  },

  /** Stop everything and delete this sandbox's data. */
  async down() {
    await stopDaemon();
    await remove(name);
    rmSync(files.state, { force: true, recursive: true });
  },

  /** List the sandboxes on this machine. */
  async ls() {
    for (const sandbox of await sandboxes()) {
      console.log(
        `${sandbox.state}\t${address(sandbox.name)}\t${sandbox.checkout}`
      );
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
