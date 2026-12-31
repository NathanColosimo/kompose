# Sandbox

A sandbox is one checkout's own copy of the whole app: its own Postgres and
Redis, and a production build of the web app, at its own address. Use it to
see or test a change. Every git worktree gets a separate one, so any number of
agents can work on one machine without touching each other's data or ports.

```sh
bun sandbox up     # build this checkout and serve it; prints the address
bun sandbox down   # stop it and delete its data
bun sandbox ls     # every sandbox on this machine
```

Run `bun sandbox up` again after changing code. It needs Docker running
(OrbStack) and Node 26. The code is `packages/sandbox`.

- **It sleeps.** After 30 minutes without a request, the server and the
  containers stop. The next request starts them again and is answered about
  2.3 s later. Asleep, a sandbox is one Node process (about 100 MB); awake it
  is about 350 MB.
- **It outlives whoever started it.** The user's service manager runs the
  daemon (launchd on macOS, systemd on Linux), so it is not a child of the
  shell that ran `up`. An agent's harness ends what the agent started when the
  agent's session ends, T3 Code included, and the address has to answer after
  that. The service manager also starts the daemon again if it dies. A GitHub
  runner has a systemd for its user too.
- **Data stays until `down`.** Sleeping, `up` and rebooting keep what is in
  Postgres and Redis. After a reboot the daemon is gone: `ls` says `stopped`
  and the address doesn't answer until the next `bun sandbox up`.
- **`up` ends open requests.** It replaces the server, so a browser tab's
  sync stream ends and the tab reconnects.
- **It cleans up after itself.** `t3.json` has a "Stop sandbox" action that T3
  Code runs when a thread settles, on a machine where the project's actions
  were imported in T3 Code's settings. If a checkout is deleted without `bun
  sandbox down`, its sandbox removes its containers within a minute, and every
  `bun sandbox` command removes containers whose checkout is gone. A daemon
  that is killed takes its server with it. If nothing starts it again, the
  next `bun sandbox` command in any checkout stops its containers, since only
  that daemon would have put them to sleep.

Logs are in `.sandbox/` in the checkout: `server.log` (the server's output,
replaced at each start) and `daemon.log`.

## Signing in

`bun sandbox up` prints a link that signs a browser in:
`<address>/__sandbox/sign-in?email=demo@kompose.test`. Any email works, and a
new one is a new, empty account. To show someone a change, give them that
link. "Continue with Google" on the login page works too, and shows the
sandbox's own page where Google's would be. Code signs in with `signIn(email)`
in `packages/sandbox/src/sign-in.ts`. Either way it is the app's real Google
sign-in, answered by the sandbox's own Google.

## Third parties

The sandbox runs its own stand-in for each third party the server calls,
built with [emulate](https://emulate.dev) in `packages/sandbox/src`. Calls
the server makes with `fetch` to that party's hosts go to the stand-in, and
its state is a file in `.sandbox/`, kept as long as the database.

- **So far there is Google sign-in only.** A Google Calendar call is refused
  like any other outside call, which the app reports as a failed request, and
  "Continue with Apple" leads to Apple's real page.
- **Not emulate's own Google.** It only knows the accounts it is started
  with, and tests need a new account per file. Its routes can't be added to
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
- **The build is the one that ships:** `vite build`, run on Node. There is no
  hot reload. For that, use `bun dev`, which shares one database and uses real
  credentials.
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
- **Without Portless**, as in CI, the address is
  `http://<folder>-<hash>.kompose.localhost:<port>`. The port is made from the
  sandbox's name, so each sandbox keeps its own. The name is there for
  browsers, which send any `.localhost` name to this machine and keep cookies
  by host name, whatever the port: as plain `localhost`, signing in to one
  sandbox signed you out of every other.
