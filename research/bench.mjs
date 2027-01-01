#!/usr/bin/env node
/**
 * What it costs to give a checkout its own running copy of the app, piece by
 * piece, on this machine. Research only: never merged.
 *
 *   node research/bench.mjs            # everything, about 6 minutes
 *   node research/bench.mjs data dev   # only the named parts
 *   BENCH_QUICK=1 node research/bench.mjs build data built   # `data` only starts the pair
 *
 * Parts: machine, build, sandbox, data, built, dev, proxy, activation.
 * Prints progress to stderr and one JSON object to stdout.
 *
 * It needs Docker running, Node 26, and `bun install` done in this checkout.
 * It creates containers named kompose-bench-* and this checkout's own
 * sandbox, and removes both when it ends.
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");
const web = path.join(root, "apps/web");
const linux = process.platform === "linux";
const parts = process.argv.slice(2);
const wanted = (part) => parts.length === 0 || parts.includes(part);
const results = {};
const log = (...line) => console.error(...line);

// --- measuring -------------------------------------------------------------

const ms = (since) => Math.round(performance.now() - since);
async function timed(step) {
  const since = performance.now();
  const value = await step();
  return { ms: ms(since), value };
}
const median = (numbers) =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

/** A process and everything it started. */
function tree(pid) {
  const rows = execFileSync("ps", ["-eo", "pid=,ppid=,rss="])
    .toString()
    .trim()
    .split("\n")
    .map((row) => row.trim().split(/\s+/u).map(Number));
  const found = rows.filter(([id]) => id === pid);
  for (const [parent] of found) {
    found.push(...rows.filter(([, ppid]) => ppid === parent));
  }
  return found;
}

/**
 * Memory of a process tree in MB. `rss` counts shared pages once per process.
 * `real` is what the system charges the tree: PSS on Linux, the physical
 * footprint on macOS.
 */
function memory(pid) {
  const processes = tree(pid);
  const rss = Math.round(
    processes.reduce((sum, [, , kb]) => sum + kb, 0) / 1024
  );
  let real = 0;
  for (const [id] of processes) {
    try {
      if (linux) {
        const rollup = readFileSync(`/proc/${id}/smaps_rollup`, "utf8");
        real += Number(/^Pss:\s+(\d+) kB/mu.exec(rollup)?.[1] ?? 0) / 1024;
      } else {
        const text = execFileSync("footprint", [`${id}`]).toString();
        const [, amount, unit] =
          /phys_footprint: ([\d.]+) (KB|MB|GB)/u.exec(text) ?? [];
        real += Number(amount ?? 0) * { GB: 1024, KB: 1 / 1024, MB: 1 }[unit];
      }
    } catch {
      // The process ended between the list and the look.
    }
  }
  return { processes: processes.length, real: Math.round(real), rss };
}

/** CPU seconds a process tree has used so far. */
function cpu(pid) {
  let seconds = 0;
  for (const [id] of tree(pid)) {
    try {
      if (linux) {
        const stat = readFileSync(`/proc/${id}/stat`, "utf8");
        const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        seconds += (Number(fields[11]) + Number(fields[12])) / 100;
      } else {
        const text = execFileSync("ps", ["-o", "time=", "-p", `${id}`])
          .toString()
          .trim();
        seconds += text
          .split(":")
          .reduce((total, piece) => total * 60 + Number(piece), 0);
      }
    } catch {
      // Ended.
    }
  }
  return seconds;
}

async function idleCpu(pid, seconds = 20) {
  const before = cpu(pid);
  await wait(seconds * 1000);
  return Number((((cpu(pid) - before) / seconds) * 100).toFixed(2));
}

/** One GET. A refused connection is an answer of status 0. */
function get(url, headers = {}) {
  const since = performance.now();
  return new Promise((resolve) => {
    const request = http.get(url, { agent: false, headers }, (answer) => {
      answer.resume();
      answer.once("end", () =>
        resolve({ ms: ms(since), status: answer.statusCode })
      );
    });
    request.once("error", () => resolve({ ms: ms(since), status: 0 }));
  });
}

/** Milliseconds until `url` answers at all. */
async function answers(url, child, limit = 180_000) {
  const since = performance.now();
  while (ms(since) < limit) {
    if (child && (child.exitCode !== null || child.signalCode !== null)) {
      throw new Error("the process ended before it answered");
    }
    // biome-ignore lint/performance/noAwaitInLoops: one try at a time
    const { status } = await get(url);
    if (status) {
      return ms(since);
    }
    await wait(25);
  }
  throw new Error(`${url} did not answer in ${limit} ms`);
}

function freePort() {
  return new Promise((resolve) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

const docker = (...args) => run("docker", args).then(({ stdout }) => stdout);
const PROJECT = `kompose-bench-${process.pid}`;
const composeFile = path.join(root, "packages/sandbox/compose.yml");
const compose = (...args) =>
  docker("compose", "--project-name", PROJECT, "--file", composeFile, ...args);
const hostPort = async (service, port) =>
  Number((await compose("port", service, `${port}`)).trim().split(":").at(-1));
const containerMemory = async (prefix) =>
  (await docker("stats", "--no-stream", "--format", "{{.Name}} {{.MemUsage}}"))
    .split("\n")
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.replace(/ \/.*$/u, ""));

/** SQL in the bench's Postgres, with the server's own timing of each line. */
async function sql(container, statements) {
  const { stdout } = await run("docker", [
    "exec",
    container,
    "psql",
    "--username=postgres",
    "--dbname=template1",
    "--quiet",
    "--tuples-only",
    "--no-align",
    "--command=\\timing on",
    ...statements.map((statement) => `--command=${statement}`),
  ]);
  return [...stdout.matchAll(/^Time: ([\d.]+) ms/gmu)].map(([, time]) =>
    Math.round(Number(time))
  );
}

async function part(name, step) {
  if (!wanted(name)) {
    return;
  }
  log(`\n== ${name}`);
  const since = performance.now();
  try {
    results[name] = await step();
  } catch (error) {
    results[name] = { error: `${error?.message ?? error}`.slice(0, 600) };
  }
  log(JSON.stringify(results[name], null, 1));
  log(`(${ms(since)} ms)`);
}

// --- the parts -------------------------------------------------------------

const { buildEnv, serverEnv, keeper, name } = await import(
  "../packages/sandbox/src/sandbox.ts"
);
const sandboxCli = (...args) =>
  run(process.execPath, [path.join(root, "packages/sandbox/src/cli.ts"), ...args]);

await part("machine", async () => {
  const text = (command, ...args) =>
    run(command, args).then(
      ({ stdout }) => stdout.trim(),
      () => undefined
    );
  const meminfo = linux ? readFileSync("/proc/meminfo", "utf8") : "";
  const gb = (key) =>
    Number(
      (
        Number(new RegExp(`^${key}:\\s+(\\d+)`, "mu").exec(meminfo)?.[1]) /
        1024 /
        1024
      ).toFixed(1)
    );
  return {
    bun: await text("bun", "--version"),
    containersRunning: (await text("docker", "ps", "--quiet"))
      ?.split("\n")
      .filter(Boolean).length,
    cores: os.cpus().length,
    cpu: os.cpus()[0]?.model,
    disks: linux
      ? await text("lsblk", "--nodeps", "--output", "NAME,ROTA,SIZE,MODEL")
      : undefined,
    docker: await text(
      "docker",
      "info",
      "--format",
      "{{.ServerVersion}} {{.Driver}} {{.DockerRootDir}} {{.OperatingSystem}}"
    ),
    dockerRootFilesystem: linux
      ? await text("sh", "-c", "df --output=fstype,source $(docker info --format '{{.DockerRootDir}}') | tail -1")
      : undefined,
    filesystem: linux
      ? await text("sh", "-c", "df --output=fstype,source . | tail -1")
      : await text("sh", "-c", "mount | grep ' on / ' | head -1"),
    kvm: linux ? existsSync("/dev/kvm") : undefined,
    load: os.loadavg().map((value) => Number(value.toFixed(1))),
    memoryAvailableGb: linux ? gb("MemAvailable") : undefined,
    memoryGb: Number((os.totalmem() / 2 ** 30).toFixed(1)),
    node: process.version,
    platform: `${process.platform} ${process.arch} ${os.release()}`,
    swapGb: linux ? gb("SwapTotal") : undefined,
    zram: linux ? existsSync("/sys/block/zram0") : undefined,
  };
});

await part("build", async () => {
  const turbo = (...extra) =>
    timed(() =>
      run(
        path.join(root, "node_modules/.bin/turbo"),
        ["run", "build", "--filter=web", "--output-logs=errors-only", ...extra],
        { cwd: root, env: { ...process.env, ...buildEnv } }
      )
    ).then((result) => result.ms);
  return { fromScratchMs: await turbo("--force"), fromCacheMs: await turbo() };
});

await part("sandbox", async () => {
  // The whole thing as it is today: `bun sandbox up`, sleep, wake, `down`.
  const first = (await timed(() => sandboxCli("up"))).ms;
  const again = (await timed(() => sandboxCli("up"))).ms;
  const daemon = keeper();
  const at = `http://127.0.0.1:${daemon.port}`;
  await get(`${at}/login`);
  await wait(3000);
  const server = tree(daemon.pid).find(([id]) => id !== daemon.pid)?.[0];
  const awake = {
    containers: await containerMemory(`kompose-sandbox-${name}`),
    daemonAndServer: memory(daemon.pid),
    server: server ? memory(server) : undefined,
  };
  const wakes = [];
  for (let round = 0; round < 3; round += 1) {
    // What the daemon does after half an hour without a request.
    const child = tree(daemon.pid).find(([id]) => id !== daemon.pid)?.[0];
    process.kill(child, "SIGKILL");
    // biome-ignore lint/performance/noAwaitInLoops: one round at a time
    await docker("compose", "--project-name", `kompose-sandbox-${name}`, "stop");
    await wait(500);
    wakes.push((await get(`${at}/api/auth/ok`)).ms);
  }
  // Asleep: the server and the containers are stopped, the daemon stays.
  const child = tree(daemon.pid).find(([id]) => id !== daemon.pid)?.[0];
  process.kill(child, "SIGKILL");
  await docker("compose", "--project-name", `kompose-sandbox-${name}`, "stop");
  await wait(3000);
  const result = {
    ...awake,
    againMs: again,
    asleep: memory(daemon.pid),
    firstMs: first,
    wakeFromSleepMs: wakes,
  };
  result.downMs = (await timed(() => sandboxCli("down"))).ms;
  return result;
});

let database;
let redis;
await part("data", async () => {
  const result = {};
  await compose("pull", "--quiet").catch(() => undefined);

  // A pair of containers per checkout, as today.
  result.pairCreateMs = (await timed(() => compose("up", "--detach", "--wait"))).ms;
  database = await hostPort("postgres", 5432);
  redis = await hostPort("redis", 6379);
  const url = `postgres://postgres:sandbox@127.0.0.1:${database}/postgres`;
  result.migrateMs = (
    await timed(() =>
      run("bun", ["run", "db:migrate"], {
        cwd: path.join(root, "packages/db"),
        env: { ...process.env, ...buildEnv, DATABASE_URL: url },
      })
    )
  ).ms;
  result.pairMemory = await containerMemory(PROJECT);
  const postgres = (await compose("ps", "--quiet", "postgres")).trim();
  if (process.env.BENCH_QUICK) {
    // Enough for the `built` and `dev` parts, without the disk-heavy rounds.
    return result;
  }

  result.pairStopMs = [];
  result.pairStartMs = [];
  for (let round = 0; round < 3; round += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: one round at a time
    result.pairStopMs.push((await timed(() => compose("stop"))).ms);
    result.pairStartMs.push(
      (await timed(() => compose("up", "--detach", "--wait"))).ms
    );
  }
  // Frozen instead of stopped: the memory stays, the CPU use ends.
  result.pairPauseMs = [];
  result.pairUnpauseMs = [];
  for (let round = 0; round < 3; round += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: one round at a time
    result.pairPauseMs.push((await timed(() => compose("pause"))).ms);
    result.pairUnpauseMs.push((await timed(() => compose("unpause"))).ms);
  }
  database = await hostPort("postgres", 5432);
  redis = await hostPort("redis", 6379);

  // One Postgres for the machine, and a database per checkout copied from
  // one that already has the tables.
  const make = (from, how) =>
    Array.from(
      { length: 5 },
      (_, index) =>
        `CREATE DATABASE ${from}_${how.replaceAll(/\W/gu, "")}_${index} TEMPLATE ${from} ${how}`
    );
  result.databaseMb = Number(
    (
      await run("docker", [
        "exec",
        postgres,
        "psql",
        "--username=postgres",
        "--tuples-only",
        "--no-align",
        "--command=SELECT pg_database_size('postgres') / 1024 / 1024",
      ])
    ).stdout.trim()
  );
  await sql(postgres, ["CREATE DATABASE seeded TEMPLATE postgres"]);
  result.copyDatabaseMs = {
    default: await sql(postgres, make("seeded", "")),
    fileCopy: await sql(postgres, make("seeded", "STRATEGY=FILE_COPY")),
  };
  await sql(postgres, [
    "ALTER SYSTEM SET file_copy_method = 'clone'",
    "SELECT pg_reload_conf()",
  ]);
  await wait(500);
  result.copyDatabaseMs.fileClone = await sql(
    postgres,
    make("seeded", "STRATEGY=FILE_COPY").map((line) =>
      line.replace("FILE_COPY_", "CLONE_")
    )
  );
  result.dropDatabaseMs = await sql(
    postgres,
    Array.from({ length: 5 }, (_, index) => `DROP DATABASE seeded__${index}`)
  );
  result.memoryWith11Databases = await containerMemory(PROJECT);

  // A new Postgres alone, on the disk and in memory.
  const fresh = async (...mount) => {
    const times = [];
    for (let round = 0; round < 3; round += 1) {
      const since = performance.now();
      // biome-ignore lint/performance/noAwaitInLoops: one round at a time
      const id = (
        await docker(
          "run",
          "--detach",
          "--name",
          `${PROJECT}-fresh-${round}`,
          "--env=POSTGRES_PASSWORD=sandbox",
          "--env=POSTGRES_INITDB_ARGS=--no-sync",
          ...mount,
          "postgres:18.7-alpine",
          "postgres",
          "-c",
          "synchronous_commit=off"
        )
      ).trim();
      while (ms(since) < 120_000) {
        const ready = await run("docker", [
          "exec",
          id,
          "pg_isready",
          "--host=127.0.0.1",
          "--username=postgres",
        ]).then(
          () => true,
          () => false
        );
        if (ready) {
          break;
        }
        await wait(50);
      }
      times.push(ms(since));
      await docker("rm", "--force", "--volumes", id);
    }
    return times;
  };
  result.newPostgresOnDiskMs = await fresh();
  result.newPostgresInMemoryMs = await fresh("--tmpfs=/var/lib/postgresql");
  return result;
});

/** Start a server, look at it awake, idle and frozen, then end it. */
async function serve(program, extraEnv) {
  const port = await freePort();
  const at = `http://127.0.0.1:${port}`;
  const since = performance.now();
  const child = spawn(process.execPath, program(port), {
    cwd: web,
    // Its own process group, so the whole tree can be frozen and ended.
    detached: true,
    env: {
      HOME: process.env.HOME,
      PATH: process.env.PATH,
      ...serverEnv({ database, emulators: {}, redis }),
      HOST: "127.0.0.1",
      PORT: `${port}`,
      ...extraEnv,
    },
    stdio: "ignore",
  });
  try {
    const result = { readyMs: await answers(`${at}/api/auth/ok`, child) };
    result.memoryReady = memory(child.pid);
    result.firstLogin = await get(`${at}/login`);
    result.secondLogin = await get(`${at}/login`);
    result.firstDashboard = await get(`${at}/dashboard`);
    result.startToFirstPageMs = ms(since);
    await wait(3000);
    result.memoryAfterPages = memory(child.pid);
    result.idleCpuPercent = await idleCpu(child.pid);
    process.kill(-child.pid, "SIGSTOP");
    await wait(5000);
    result.frozenCpuPercent = await idleCpu(child.pid, 5);
    process.kill(-child.pid, "SIGCONT");
    result.afterThaw = await get(`${at}/login`);
    result.memoryAfterThaw = memory(child.pid);
    return result;
  } finally {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // It ended by itself, and the error above says so.
    }
  }
}

await part("built", () => {
  if (!database) {
    throw new Error("needs the data part");
  }
  return serve(() => [".output/server/index.mjs"], {});
});

await part("dev", async () => {
  if (!database) {
    throw new Error("needs the data part");
  }
  const start = () =>
    serve(
      (port) => [
        "node_modules/vite/bin/vite.js",
        "--host",
        "127.0.0.1",
        "--strictPort",
        "--port",
        `${port}`,
      ],
      // Nitro's dev server asks for approval of requests it takes for another
      // machine's.
      { NITRO_DEV_ACCESS_CONTROL: "false" }
    );
  // The first start fills Vite's cache of prepared packages.
  return { first: await start(), second: await start() };
});

await part("proxy", async () => {
  const upstream = http
    .createServer((_, response) => response.end("ok"))
    .listen(0, "127.0.0.1");
  await new Promise((resolve) => upstream.once("listening", resolve));
  const source = path.join(root, "research/idle-proxy.ts");
  const scratch = mkdtempSync(path.join(os.tmpdir(), "kompose-bench-"));
  const binary = path.join(scratch, "idle-proxy");
  const compiled = await timed(() =>
    run("bun", ["compile", source, "--outfile", binary], { cwd: root })
  ).then(
    (result) => ({ ms: result.ms, mb: Math.round(readFileSync(binary).length / 2 ** 20) }),
    (error) => ({ error: `${error.stderr ?? error.message}`.slice(0, 300) })
  );
  const runtimes = {
    node: [process.execPath, source],
    bun: ["bun", source],
    ...(compiled.error ? {} : { bunCompiled: [binary] }),
  };
  const result = { compile: compiled };
  for (const [runtime, [program, ...args]] of Object.entries(runtimes)) {
    const since = performance.now();
    const child = spawn(program, args, {
      env: { ...process.env, UPSTREAM: `${upstream.address().port}` },
      stdio: ["ignore", "pipe", "ignore"],
    });
    try {
      // biome-ignore lint/performance/noAwaitInLoops: one runtime at a time
      const port = await new Promise((resolve, reject) => {
        child.stdout.once("data", (line) => resolve(`${line}`.split(" ")[1].trim()));
        child.once("exit", () => reject(new Error(`${runtime} ended`)));
      });
      const listeningMs = ms(since);
      await wait(10_000);
      const idle = memory(child.pid);
      for (let request = 0; request < 300; request += 1) {
        await get(`http://127.0.0.1:${port}/`);
      }
      await wait(10_000);
      result[runtime] = {
        afterRequests: memory(child.pid),
        idle,
        idleCpuPercent: await idleCpu(child.pid, 10),
        listeningMs,
      };
    } catch (error) {
      result[runtime] = { error: `${error.message}` };
    } finally {
      child.kill("SIGKILL");
    }
  }
  upstream.close();
  rmSync(scratch, { force: true, recursive: true });
  return result;
});

await part("activation", async () => {
  // Nothing runs until a connection arrives: the service manager listens.
  const port = await freePort();
  const unit = `kompose-bench-activation-${process.pid}`;
  const script = path.join(root, "research/activated.mjs");
  const scratch = mkdtempSync(path.join(os.tmpdir(), "kompose-bench-"));
  const domain = `gui/${process.getuid()}`;
  if (linux) {
    await run("systemd-run", [
      "--user",
      "--quiet",
      `--unit=${unit}`,
      `--socket-property=ListenStream=127.0.0.1:${port}`,
      "--setenv=LISTEN_FD=3",
      process.execPath,
      script,
    ]);
  } else {
    const plist = path.join(scratch, `${unit}.plist`);
    writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>Label</key><string>${unit}</string>
  <key>ProgramArguments</key><array><string>${process.execPath}</string><string>${script}</string></array>
  <key>Sockets</key><dict><key>Listeners</key><dict>
    <key>SockNodeName</key><string>127.0.0.1</string>
    <key>SockServiceName</key><string>${port}</string>
  </dict></dict>
  <key>inetdCompatibility</key><dict><key>Wait</key><true/></dict>
</dict></plist>`
    );
    await run("launchctl", ["bootstrap", domain, plist]);
  }
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  try {
    const rounds = [];
    for (let round = 0; round < 5; round += 1) {
      const since = performance.now();
      // biome-ignore lint/performance/noAwaitInLoops: one round at a time
      const pid = Number(await (await fetch(`http://127.0.0.1:${port}/`)).text());
      const coldMs = ms(since);
      const warm = performance.now();
      await fetch(`http://127.0.0.1:${port}/`);
      const warmMs = ms(warm);
      const left = performance.now();
      while (alive(pid) && ms(left) < 10_000) {
        await wait(50);
      }
      rounds.push({ coldMs, goneAfterIdle: !alive(pid), pid, warmMs });
    }
    return { rounds, with: linux ? "systemd socket unit" : "launchd socket" };
  } finally {
    await (linux
      ? run("systemctl", ["--user", "stop", `${unit}.socket`, `${unit}.service`])
      : run("launchctl", ["bootout", `${domain}/${unit}`])
    ).catch(() => undefined);
    rmSync(scratch, { force: true, recursive: true });
  }
});

// --- clearing up -----------------------------------------------------------

if (wanted("data")) {
  await compose("down", "--volumes").catch(() => undefined);
  for (let round = 0; round < 3; round += 1) {
    await docker("rm", "--force", "--volumes", `${PROJECT}-fresh-${round}`).catch(
      () => undefined
    );
  }
}
if (wanted("sandbox")) {
  await sandboxCli("down").catch(() => undefined);
}
console.log(JSON.stringify(results, null, 2));
