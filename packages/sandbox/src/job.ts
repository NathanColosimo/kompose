/**
 * Starts a process that is nobody's child. A coding agent's harness ends
 * what the agent started when the agent's session ends, detached processes
 * too (T3 Code does), and a sandbox is for whoever opens its address after
 * that. So the user's service manager runs a sandbox's daemon: launchd on
 * macOS, systemd on Linux, which a GitHub runner has too.
 */
import { setTimeout as wait } from "node:timers/promises";
import { run } from "./sandbox.ts";

const launchd = process.platform === "darwin";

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
  await stop(job.name);
  if (launchd) {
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
}

/** End whatever `start` started as `name`. */
export async function stop(name: string) {
  const stopped = launchd
    ? run("launchctl", ["remove", name])
    : run("systemctl", ["--user", "stop", name]);
  // Fails when nothing runs under the name.
  await stopped.catch(() => undefined);
  if (launchd) {
    // `remove` only asks. The name is taken until the job has ended, and
    // `list` fails once it has.
    const listed = () =>
      run("launchctl", ["list", name]).then(
        () => true,
        () => false
      );
    // biome-ignore lint/performance/noAwaitInLoops: one look at a time
    while (await listed()) {
      await wait(50);
    }
  }
}

/**
 * End the calling process, which `start` started as `name`. launchd starts a
 * job again when its process exits, so there the job is removed, which ends
 * the process with a signal.
 */
export async function leave(name: string) {
  if (launchd) {
    await stop(name);
  }
  process.exit();
}
