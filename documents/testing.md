# Testing

A test is there to fail when a change breaks something a user does.
`bun run test` runs them all.

## What a test must be

- **It checks a result:** what the caller got back, or what is stored
  afterwards. Never which functions ran, how often, or with what arguments.
- **It replaces none of our code.** No `mock.module`, no spies, no fake
  database or Redis: the code runs as it ships. Only third parties are stood
  in for, by the sandbox, outside the app's code (see
  [sandbox.md](./sandbox.md)).
- **It is simpler than the code it tests.** The expected value is written
  out, not computed the way the code computes it.
- **It has been seen to fail.** Before keeping a test, break the code it
  covers in a small way and run it. If it still passes, delete it.
- **Something can go wrong there.** No test for a constant, a type, or code
  that only passes values along.

## Where a test goes

| What it tests | Where | What it runs against |
| --- | --- | --- |
| Logic that needs no server | `packages/<name>/test/` | The package's code |
| The API, or anything else that needs the app running | `tests/` | This checkout's sandbox |

A package gets a `test` script (`bun test`) with its first test, and `test`
in its tsconfig's `include` if that lists folders. The folder must be named
`test`: Turbo leaves those out of what the server is built from
(`turbo.json`), so a change to a logic test runs that package's tests again
and not the app's.

`tests/` is a package of its own because Turbo decides what to run again from
the package graph. It depends on `web`, and its `test` task on `web#build`,
so a change to anything the server is built from runs these tests again and a
change to anything else doesn't.

## Running

`bun run test` is `turbo run test` with the sandbox's settings, and passes
its arguments on (`--filter=@kompose/tests`, `--affected`). Turbo skips a
package whose tests passed on the same code. When the tests in `tests/` have
to run, Turbo builds the app and their script starts the sandbox, so they
always meet a build of the code as it is now. The other packages' tests need
no Docker.

The database is not made new. A migration that has already run is not run
again, and a table from one that is gone stays. After editing a migration, or
switching to a branch whose migrations differ, run `bun sandbox down` first.

While writing a test, skip Turbo: `bun sandbox up`, then `bun test <file>` in
`tests/`. Run `up` again after changing the app's code. Arguments after `--`
reach `bun test` through `bun run test` too, but Turbo counts them as a
change and builds the app again.

## Accounts

`account()` in `tests/support.ts` signs in a new account and returns the API
as that account. Every test makes the accounts it needs. So tests share no
data, run in any order, and work against a sandbox that has been used before.
Never write a test that needs an empty database.

The address is random because several first sign-ins at once with one new
address can fail in Better Auth (`unable_to_create_user`).
