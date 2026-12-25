/** `bun sandbox <command>`: this checkout's own copy of the whole app. */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import {
  buildEnv,
  files,
  hostname,
  name,
  PROJECT_PREFIX,
  remove,
  root,
  run,
  urls,
} from "./sandbox.ts";

const toDaemon = (action: string) =>
  fetch(
    `http://127.0.0.1:${readFileSync(files.port, "utf8")}/__sandbox/${action}`,
    { method: "POST" }
  );

/** Whether this checkout's daemon is running: it answers on its port. */
const daemonRuns = () =>
  existsSync(files.port) &&
  toDaemon("").then(
    () => true,
    () => false
  );

async function ask(action: "down" | "restart" | "route") {
  const response = await toDaemon(action);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(text);
  }
  return text;
}

async function startDaemon() {
  mkdirSync(files.state, { recursive: true });
  rmSync(files.port, { force: true });
  const log = openSync(files.daemonLog, "a");
  const daemon = spawn(
    process.execPath,
    [path.join(import.meta.dirname, "daemon.ts")],
    { detached: true, stdio: ["ignore", log, log, "ipc"] }
  );
  // It sends one message, once it listens and has written its port.
  await Promise.race([
    once(daemon, "message"),
    once(daemon, "exit").then(() => {
      throw new Error(`The daemon stopped. See ${files.daemonLog}`);
    }),
  ]);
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

/** Clear away sandboxes whose checkout was deleted without `sandbox down`. */
async function removeOrphans() {
  const orphans = (await sandboxes()).filter(
    (sandbox) => !existsSync(sandbox.checkout)
  );
  await Promise.all(orphans.map((sandbox) => remove(sandbox.name)));
}

const commands: Record<string, () => Promise<void>> = {
  /** Build this checkout and serve the build. Run it again after a change. */
  async up() {
    if (!(await daemonRuns())) {
      await startDaemon();
    }
    const url = await ask("route");
    const build = spawnSync(
      path.join(root, "node_modules/.bin/turbo"),
      ["run", "build", "--filter=web", "--ui=stream"],
      { cwd: root, env: { ...process.env, ...buildEnv(url) }, stdio: "inherit" }
    );
    if (build.status !== 0) {
      throw new Error("The build failed.");
    }
    await ask("restart");
    console.log(`\nSandbox ready at ${url}`);
  },

  /** Stop everything and delete this sandbox's data. */
  async down() {
    await ((await daemonRuns()) ? ask("down") : remove(name));
    rmSync(files.state, { force: true, recursive: true });
  },

  /** List the sandboxes on this machine. */
  async ls() {
    const known = await urls();
    for (const sandbox of await sandboxes()) {
      const url = known.get(hostname(sandbox.name)) ?? "";
      console.log(`${sandbox.state}\t${url}\t${sandbox.checkout}`);
    }
  },
};

const command = commands[process.argv[2] ?? ""];
if (!command) {
  console.error(`Usage: bun sandbox <${Object.keys(commands).join(" | ")}>`);
  process.exit(2);
}
try {
  await removeOrphans();
  await command();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
