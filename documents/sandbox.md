# Sandbox

A sandbox is one checkout's own copy of the whole app: its own Postgres and
Redis, and a production build of the web app, at its own address. Use it to
see or test a change. Every git worktree gets a separate one, so any number of
agents can work on one Mac without touching each other's data or ports.

```sh
bun sandbox up     # build this checkout and serve it; prints the address
bun sandbox down   # stop it and delete its data
bun sandbox ls     # every sandbox on this machine
```

Run `bun sandbox up` again after changing code. It needs Docker running
(OrbStack) and Node 26. The code is `packages/sandbox`.

## What runs

| Piece | What it is | How long it lives |
| --- | --- | --- |
| Daemon | One small Node process (`daemon.ts`). Every request to the sandbox goes through it. | From `up` until `down` |
| Postgres and Redis | Two containers, the same images as production, on ports Docker picks | Started by a request, stopped when idle |
| Server | `next start` on Node 26, which is what production runs | Started by a request, stopped when idle |

- **It sleeps.** After 30 minutes without a request, the daemon stops the
  server and the containers. The next request starts them again and is
  answered about 2.5 s later. Asleep, a sandbox is the daemon alone (about
  100 MB); awake it is about 350 MB.
- **Data stays until `down`.** Sleeping and rebooting keep it. After a reboot
  the daemon is gone, so run `bun sandbox up` again.
- **It cleans up after itself.** T3 Code runs `bun sandbox down` when a thread
  settles (`t3.json`). If a checkout is deleted some other way, its daemon
  notices within a minute, removes its containers and exits, and every
  `bun sandbox` command removes containers whose checkout is gone.

Logs are in `.sandbox/` in the checkout: `server.log` (the server's output,
replaced at each start) and `daemon.log`.

## Rules it keeps

- **Nothing real is reachable.** `guard.ts` is loaded into the server before
  its own code and refuses every connection that doesn't go to this machine.
  A call to a third party fails, and `server.log` gets a line like
  `sandbox: outbound connection to example.com blocked`. The check is on the
  socket, because replacing `fetch` misses code that uses `node:https`, as the
  MCP sign-in does to download a client's metadata.
- **No `.env` files.** The server gets the values in `sandbox.ts` and nothing
  from the checkout's `.env`, so it behaves the same on every machine and
  can't pick up a real key. A new required variable in `packages/env` needs a
  value there, or the server fails when it starts. Skipping `.env` relies on
  `__NEXT_PROCESSED_ENV`, which Next sets itself after loading the files; it
  is not a documented option, so check it when upgrading Next.
- **The address is in the build.** `NEXT_PUBLIC_WEB_URL` is compiled in, so a
  sandbox's address is fixed before it builds and never changes. The database
  and Redis addresses are only read when the server runs, so the build uses
  fixed ones, and Turbo reuses a build until the code changes.
- **The build is the one that ships:** `next build`, with
  `NEXT_PUBLIC_DEPLOYMENT_ENV=production`. There is no hot reload. For that,
  use `bun dev`, which shares one database and uses real credentials.

## Addresses and Portless

[Portless](https://portless.sh) is a local proxy that gives each sandbox a
name and HTTPS: `https://<checkout folder>.kompose.localhost`. `sandbox up`
starts it if it isn't running (port 443, no sudo) and registers the name.
Install it globally, version 0.19 or later.

- **One proxy serves `bun dev` too.** Portless refuses an app whose list of
  top-level domains differs from the running proxy's. So the same two, `dev`
  and `localhost`, are named in three places: `publicUrl` in `sandbox.ts`, the
  root `portless:proxy` script and web's `dev` script. Change them together.
- **`local.kompose.dev` needs a hosts entry**, which a proxy started without
  sudo doesn't write. Run `sudo portless hosts sync` once, or start the proxy
  with `bun run portless:proxy` (after `portless proxy stop` if one is
  running). Sandboxes keep working under either.
- **Without Portless**, as in CI, the address is `http://localhost:4747` and
  only one sandbox can run on the machine.

## Numbers

Measured on an M-series Mac, 2026-12-24, with other agents running.

| | |
| --- | --- |
| First `up` (containers, migrations, build, start) | 11 s, of which the build is 5.5 s |
| `up` again with nothing changed | 1.6 s |
| `up` after `down` with the build cached | 5.2 s |
| First request after sleeping | 2.5 s |
| `down` | 1.0 s |
