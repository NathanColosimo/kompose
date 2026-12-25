/** `bun sandbox <command>`: this checkout's own copy of the whole app. */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  openSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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

/** Turbo with a sandbox's settings, so every run agrees on what the build is. */
const turbo = (args: string[], output: "inherit" | "pipe" = "inherit") =>
  spawnSync(path.join(root, "node_modules/.bin/turbo"), args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...buildEnv },
    stdio: ["inherit", output, output],
  });

/** Build this checkout and serve the build. Run it again after a change. */
async function up() {
  oneAtATime();
  // A build prints errors for the database and Redis it can't reach.
  const build = turbo([
    "run",
    "build",
    "--filter=web",
    "--output-logs=errors-only",
  ]);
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
  console.log(`Signed in: ${url}/__sandbox/sign-in?email=demo@kompose.test`);
}

const commands: Record<string, () => Promise<void>> = {
  up,

  /** Stop everything and delete this sandbox's data. */
  async down() {
    oneAtATime();
    await stopDaemon();
    await remove(name);
    rmSync(files.state, { force: true, recursive: true });
  },

  /**
   * Run the tests, with any arguments going to `turbo run test`. Turbo skips
   * a package whose tests passed on the same code, so the sandbox is only
   * started when a test that calls it has to run.
   */
  async test() {
    // The build's log is replayed from the cache on every run otherwise.
    const args = [
      "run",
      "test",
      "--output-logs=new-only",
      ...process.argv.slice(3),
    ];
    const dryRun = turbo([...args, "--dry=json"], "pipe");
    if (dryRun.status === 0) {
      const plan: {
        tasks: { cache: { status: string }; dependencies: string[] }[];
      } = JSON.parse(dryRun.stdout);
      const callsTheSandbox = plan.tasks.some(
        (task) =>
          task.cache.status === "MISS" &&
          task.dependencies.includes("web#build")
      );
      if (callsTheSandbox) {
        await up();
      }
    }
    // Turbo says what is wrong with arguments it couldn't plan for.
    process.exitCode = turbo(args).status ?? 1;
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
