# Sandbox

A sandbox is one checkout's own copy of the whole app: its own Postgres and
Redis, and a production build of the web app, at its own address. Use it to
see or test a change. Every git worktree gets a separate one, so any number of
agents can work on one Mac without touching each other's data or ports.

```sh
bun sandbox up     # build this checkout and serve it; prints the address
bun sandbox dev    # serve its source instead, with hot reload
bun sandbox down   # stop it and delete its data
bun sandbox ls     # every sandbox on this machine
```

Run `bun sandbox up` again after changing code. It needs Docker running
(OrbStack) and Node 26. The code is `packages/sandbox`.

- **It sleeps.** After 30 minutes without a request, the server and the
  containers stop. The next request starts them again and is answered about
  2.5 s later. Asleep, a sandbox is one Node process (about 100 MB); awake it
  is about 350 MB.
- **In T3 Code it stays while the thread's session does.** T3 Code stops what
  an agent left running a few minutes after the agent goes idle, unless a
  listening process has the thread's id (`T3CODE_THREAD_ID`) in its
  environment. The daemon has it from `up`, so T3 Code keeps the session, and
  with it the sandbox, until `down`. An idle session is about 200 MB. Turbo
  hands a task only the variables it is told to, so `turbo.json` names this
  one for `test`, whose script runs `up`. A delegated agent's session ends
  with its task, and so does a sandbox it started: run `bun sandbox up`
  yourself before you hand over the address.
- **Data stays until `down`.** Sleeping, `up` and rebooting keep what is in
  Postgres and Redis. After a reboot the daemon is gone: `ls` says `stopped`
  and the address doesn't answer until the next `bun sandbox up`.
- **`up` ends open requests.** It replaces the server, so a browser tab's
  sync stream ends and the tab reconnects.
- **It cleans up after itself.** T3 Code runs `bun sandbox down` when a thread
  settles (`t3.json`). If a checkout is deleted some other way, its sandbox
  removes its containers within a minute, and every `bun sandbox` command
  removes containers whose checkout is gone. A daemon that is killed takes
  its server with it, and the next `bun sandbox` command in any checkout
  stops its containers, since only that daemon would have put them to sleep.

Logs are in `.sandbox/` in the checkout: `server.log` (the server's output,
replaced at each start) and `daemon.log`.

## Hot reload

`bun sandbox dev` is the same sandbox with `vite dev` in place of the built
server. `up` and `dev` replace each other and keep the data. Run `dev` again
after adding a migration, which runs when the sandbox starts.

- **It costs memory.** With the calendar loaded, Vite takes about 850 MB, and
  1.3 GB on a first start, when it bundles the dependencies. The built server
  takes 160 MB.
- **It sleeps too.** A page left open doesn't stop it: hot reload's WebSocket
  doesn't count as use, and the page reloads itself after the next request
  wakes the server. A calendar page in focus does, through its sync stream.
- **The host lists in `vite.config.ts` don't matter here.** Vite and Nitro
  both accept any `.localhost` name.

## Signing in

`bun sandbox up` prints a link that signs a browser in:
`<address>/__sandbox/sign-in?email=demo@kompose.test`. Any address works, and
a new one is a new, empty account. "Continue with Google" on the login page
works too, and shows the sandbox's own page where Google's would be. Code
signs in with `signIn(email)` in `packages/sandbox/src/sign-in.ts`. Either
way it is the app's real Google sign-in, answered by the sandbox's own Google.

## Third parties

The sandbox runs its own stand-in for each third party the server calls,
built with [emulate](https://emulate.dev) in `packages/sandbox/src`. Calls
the server makes with `fetch` to that party's hosts go to the stand-in, and
its state is a file in `.sandbox/`, kept as long as the database.

- **So far there is Google sign-in only.** A Google Calendar call is refused
  like any other outside call, which the app reports as a failed request, and
  "Continue with Apple" leads to Apple's real page.
- **Not emulate's own Google.** It only knows the accounts it is started
  with, and tests need a new account per test. Its routes can't be added to
  either, and it has no recurring events or calendar-list changes, which is
  most of what the app does with a calendar.

## Rules it keeps

- **Nothing real is reachable.** `guard.ts` is loaded into every Node process
  of the build and the server before their own code, and refuses every
  connection that doesn't go to this machine. A call to a third party the
  sandbox has no stand-in for fails, and the log gets a line like
  `sandbox: outbound connection to example.com blocked`. The check is on the
  socket, because replacing `fetch` misses code that uses `node:https`, as the
  MCP sign-in does to download a client's metadata.
- **No `.env` files.** The build and the server get the values in `sandbox.ts`
  and nothing from the checkout's `.env`, so they behave the same on every
  machine and can't pick up a real key. A new required variable in
  `packages/env` needs a value there, or the build fails.
- **The build is the one that ships:** `vite build`, run on Node. Check a
  finished change with `up`: `dev` runs the app in development mode.
- **The build knows nothing about its sandbox.** The address, the database and
  Redis are read when the server starts, so checkouts with the same code and
  the same `.env` files share one entry in Turbo's cache. (`.env` files count
  because every other local build reads them.)

## Addresses and Portless

[Portless](https://portless.sh) is a local proxy that gives each sandbox a
name and HTTPS: `https://<folder>-<hash>.kompose.localhost`, where the hash is
of the checkout's path, because two checkouts can share a folder name.
`sandbox up` starts the proxy if it isn't running (port 443, no sudo) and
registers the name. Install it globally, version 0.19 or later.

- **`local.kompose.dev` needs a hosts entry**, which a proxy started without
  sudo doesn't write. Run `sudo portless hosts sync` once, or start the proxy
  with `bun run portless:proxy` (after `portless proxy stop` if one is
  running). Sandboxes keep working under either.
- **Without Portless**, as in CI, the address is `http://localhost:4747` and
  only one sandbox can run on the machine.
