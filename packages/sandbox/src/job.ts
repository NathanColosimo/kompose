/**
 * Starts a process that is nobody's child. A coding agent's harness ends
 * what the agent started when the agent's session ends, detached processes
 * too (T3 Code does), and a sandbox is for whoever opens its address after
 * that. So the user's service manager runs a sandbox's daemon: launchd on
 * macOS, systemd on Linux. Where neither answers, as on a CI runner, the
 * daemon is a detached child of `sandbox up`.
 */
import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { run } from "./sandbox.ts";

const succeeds = (program: string, ...args: string[]) =>
  run(program, args).then(
    () => true,
    () => false
  );

async function serviceManager() {
  if (process.platform === "darwin") {
    return "launchd";
  }
  // Fails where this user has no systemd of their own.
  if (await succeeds("systemctl", "--user", "show-environment")) {
    return "systemd";
  }
}

/** Docker, Bun and Portless are found by these, and nothing else is passed. */
const environment = () =>
  ["HOME", "PATH", "DOCKER_HOST"].flatMap((key) =>
    process.env[key] ? [`${key}=${process.env[key]}`] : []
  );

/** Start `command` under `name`, in place of whatever runs under it now. */
export async function start(job: {
  command: string[];
  /** Everything the process prints is added to this file. */
  log: string;
  name: string;
}) {
  const manager = await serviceManager();
  if (manager === "launchd") {
    await run("launchctl", ["remove", job.name]).catch(() => undefined);
    // The name is taken until the last job under it has ended.
    // biome-ignore lint/performance/noAwaitInLoops: one look at a time
    while (await succeeds("launchctl", "list", job.name)) {
      await wait(50);
    }
    await run("launchctl", [
      "submit",
      "-l",
      job.name,
      "-o",
      job.log,
      "-e",
      job.log,
      "--",
      "/usr/bin/env",
      ...environment(),
      ...job.command,
    ]);
    return;
  }
  if (manager === "systemd") {
    await run("systemctl", ["--user", "stop", job.name]).catch(() => undefined);
    await run("systemd-run", [
      "--user",
      "--collect",
      "--quiet",
      // As launchd does for every job, but not after `leave`.
      "--property=Restart=on-failure",
      `--unit=${job.name}`,
      `--property=StandardOutput=append:${job.log}`,
      `--property=StandardError=append:${job.log}`,
      ...environment().map((entry) => `--setenv=${entry}`),
      ...job.command,
    ]);
    return;
  }
  const log = openSync(job.log, "a");
  const [program = "", ...args] = job.command;
  spawn(program, args, {
    detached: true,
    stdio: ["ignore", log, log],
  }).unref();
}

/** End whatever `start` started as `name`. */
export async function stop(name: string) {
  const manager = await serviceManager();
  if (manager === "launchd") {
    await run("launchctl", ["remove", name]).catch(() => undefined);
  } else if (manager === "systemd") {
    await run("systemctl", ["--user", "stop", name]).catch(() => undefined);
  }
}

/**
 * End the calling process, which `start` started as `name`. launchd starts a
 * job again when its process exits, so there the job is removed, which ends
 * the process with a signal.
 */
export async function leave(name: string) {
  if ((await serviceManager()) === "launchd") {
    await stop(name);
    await wait(5000);
  }
  process.exit();
}
