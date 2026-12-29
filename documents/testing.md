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

A logic test's folder must be named `test`: Turbo leaves those out of what
the app is built from (`turbo.json`), so a change to one runs that package's
tests again and not the app's. A package needs a `test` script (`bun test`)
of its own: Turbo skips a package without one, and says nothing.

`tests/` is a package of its own because Turbo decides what to run again from
the package graph. It depends on `web` and on the sandbox, so a change to the
app, to anything the app is built from, to the sandbox or to these tests runs
them again.

## Running

`bun run test` is `turbo run test`, and passes its arguments on
(`--filter=@kompose/tests`, `--affected`). Turbo skips a package whose tests
passed on the same code. The `test` script in `tests/` is `sandbox up bun
test`: `up` builds the code as it is now, then runs the tests before it ends,
so another `bun sandbox up` or `down` in the checkout waits for them and
doesn't replace the server under them. The other packages' tests need no
Docker.

The database is not made new. A migration that has already run is not run
again, and a table from one that is gone stays. After editing a migration, or
switching to a branch whose migrations differ, run `bun sandbox down` first.

For one file, work in `tests/`. `bun run test <file>` builds, starts the
sandbox and runs it. `bun test <file>` runs it against the sandbox as it
stands, with no build: quicker while writing a test, and wrong after a change
to the app's code until `bun sandbox up` has run again.

## Accounts

`account()` in `tests/support.ts` signs in a new account and returns the API
as that account. Every test makes the accounts it needs. So tests share no
data, run in any order, and work against a sandbox that has been used before.
Never write a test that needs an empty database.

The address is random because several first sign-ins at once with one new
address can fail in Better Auth (`unable_to_create_user`).

## Other checking tools

Any tool may be run to hunt for a bug or to check a design: a model checker
where the order of steps matters (TLA-ts takes a model written in
TypeScript, `npx tla model.tla.ts`), generated inputs, anything else. Run it
from a folder outside the repo, or on a branch that is never merged. Adding
one to a `package.json` or to CI needs the owner's approval.

What a checker prints is true of the model, not yet of the code. Run the same
steps against a sandbox before calling it a bug.
