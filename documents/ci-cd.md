# CI/CD

Two GitHub Actions entry points run everything; nothing ships from a laptop.

- `.github/workflows/ci.yml` runs on pull requests and pushes to `main`.
- `.github/workflows/release.yml` runs on pushes to `main` and ships what
  changed. `main` is the only (stable) channel.

## PR checks (`ci.yml`)

| Job | What it checks |
| --- | --- |
| Lint and format | `bun lint --max-warnings 0` and `bun fmt --check` |
| Lint workflows | `actionlint` (with `shellcheck` on `run:` blocks) on `.github/workflows/` |
| Type-check and build | `turbo run type-check test --affected` (tests: `bun test` in every app and package with a `test` script; the tests of `task-parser` and `native` read the task parser's weights, which come from Git LFS through `actions/cache`), then `turbo run build doctor --affected`: the iOS bundle (`expo export`, including the Hermes bytecode compile), the web app, the Electron main/preload build, and `expo-doctor` (app config and native dependencies; it calls the Expo API, so it can fail on network issues) |
| Migrations | Checks the migrations against the schema, applies them to a fresh Postgres database, then runs the API and auth tests |

`--affected` runs only the packages changed since the PR base
(`origin/<base>`) or, on `main`, the previous push (`TURBO_SCM_BASE`).
Turbo uses the Vercel remote cache when `TURBO_TOKEN`/`TURBO_TEAM` are set, so
work done in CI, on Vercel, or locally (if logged in) is not repeated.
`SKIP_ENV_VALIDATION=1` lets type-checks and the web build run without secrets.
The build still needs `WEB_URL`, for the sitemap and the pages' own addresses.
Vercel builds web again with the production env vars, and that build fails if
one is missing.

The native `doctor` script sets `EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK`.
That check compares packages with the newest SDK patch releases, so every
Expo patch would fail PRs that touch dependencies. Bump them on purpose with
`npx expo install --check` in `apps/native`; a new native patch ships a new
iOS binary, not an OTA update.

## Releases (`release.yml`)

```
push to main
 └─ changes: what changed since each target last shipped?
     └─ web (if changed): Vercel builds a staged production deployment
         → drizzle-kit migrate → vercel promote (traffic switches here)
         ├─ mobile (if changed): same fingerprint → Linux runner: eas update (OTA)
         │                       new fingerprint → macOS runner: eas build --local → altool upload
         └─ desktop (if the shell changed): Windows and Linux installers
                         → macOS signing and verification → one GitHub release
```

- Mobile and desktop wait for web. If web or the migration fails, they don't
  run; if web had no changes, they run right away. Clients are never ahead of
  the API they call.
- Each target releases one run at a time (job-level `concurrency`), so a
  20-minute native iOS build never holds up a web deploy. A job ships
  everything since that target's last shipped tag.
- Every job gets a turn (`queue: max`, up to 100 waiting per group), in the
  order it reached its group.
  That is after its run's `changes` job, so not always commit order: when PRs
  merge seconds apart, an older commit's job can come after a newer one's.
- So once its turn comes, each job checks its target's `shipped/*` tag
  (`.github/scripts/shipped-newer.sh`). If the tag is already on a newer
  commit, the job logs a notice, ships nothing, and leaves the tag alone. The
  web check runs before staging, so such a run doesn't deploy, migrate, or
  promote. Its mobile and desktop jobs still run and make the same check
  against their own tags. Each target ends on the newest commit that changed
  it, whatever order the jobs ran in.
- Desktop also rechecks the fingerprint in `shipped/desktop` once its turn
  comes, so an earlier run that already shipped the same shell doesn't produce
  a duplicate release. Mobile rechecks what changed since `shipped/mobile` for
  the same reason.
- The mobile job pulls the task parser's weights from Git LFS, through the
  same `actions/cache` as CI: the app bundles them as an asset
  ([mobile.md](./mobile.md#task-parser)), in an OTA update and in a binary.
  Without them Metro would bundle the 130-byte LFS pointer.
- The staged deployment (`vercel deploy --prod --skip-domain`) is built on
  Vercel with the project's production env vars and turbo remote cache, but
  serves no traffic until `vercel promote`. A failed migration leaves the
  current deployment live.
- Vercel bills a build's time, rounded up to a whole minute, times the
  machine's cores. So the project builds on Basic, the smallest machine (set in
  Vercel's project settings, not here), and the deploy saves no build cache.
  Building on the runner and uploading with `--prebuilt` was tried and dropped:
  it is billed the same minute, and Nitro then leaves out the immutable files
  that open tabs load after a deploy.
- Before migrating, `vercel curl` POSTs to `/api/rpc/tags/list` on the staged
  deployment with no session and expects oRPC's `UNAUTHORIZED` error. That
  proves the route, auth context, and API code load. It doesn't touch the
  database, so it works before migrations run.
- Vercel's Git integration stays off (`apps/web/vercel.json`), so there are no
  preview deployments.
- Functions run on Node.js 26 (`engines.node` in `apps/web/package.json`).
  Vercel's bytecode caching covers only CommonJS code, so it doesn't help the
  ES modules Nitro builds. Bun is still the package manager and runs the
  tooling and tests.
  Without `bunVersion`, Vercel's default Bun is 1.3, so `installCommand`
  runs `bunx bun@1.5.0 install` (Vercel's documented way to pin it). Bump it
  together with `packageManager` in the root `package.json`.
  Server packages (`api`, `auth`, `cronometer`, `db`, `env`, `whoop`, `redis`)
  type-check against Node's types only, so a Bun-only API there fails
  `bun check`. The `*.test.ts` files in `api` and `auth` run under Bun, so
  `type-check` checks them in a second pass with Bun's types
  (`tsconfig.test.json`).
  `buildCommand` in `vercel.json` is `turbo run build`;
  migrations only run in the workflow, never in a Vercel build.

### What "changed" means

Each target remembers the commit it last shipped with a moving tag, so a
failed or skipped run never loses changes: the next run compares against the
last *successful* release, not the previous commit.

| Target | Ships when | Marker tags |
| --- | --- | --- |
| Web + migrations | `turbo query affected --packages web` since `shipped/web` | `shipped/web` |
| Mobile | `turbo query affected --packages native` since `shipped/mobile` | `shipped/mobile`; `shipped/ios-binary` (message: the latest binary's fingerprint) |
| Desktop | the desktop fingerprint differs from the one in `shipped/desktop` | `shipped/desktop` (message: the released fingerprint), `v<version>` |

- **Mobile fingerprint**: `expo-updates runtimeversion:resolve`, the same value
  as the app's `runtimeVersion` (policy `fingerprint`). It changes with native
  dependencies, config plugins, and app config, not with JS or `package.json`
  scripts (`apps/native/fingerprint.config.js`). If it matches the
  latest submitted binary (`shipped/ios-binary`), an OTA update reaches it;
  otherwise a new binary is built, including when a revert returns to an older
  fingerprint, since OTA updates only reach binaries with the same runtime.
  Server-only changes also mark `native` as affected, which publishes an
  identical OTA update. Don't leave `packages/api` out of the check: the app
  bundles some of its code (`routers/task/subtasks.ts`, `rpc-serializer.ts`).
- **Uploading**: the runner sends the binary to App Store Connect itself
  (`xcrun altool --upload-package --wait`) and waits for Apple to process it,
  usually 5 to 15 minutes. `shipped/ios-binary` moves only after that. A
  build Apple turns down should fail the job there instead of only sending
  an email; that hasn't happened yet, so it is unconfirmed. EAS Submit isn't
  used: on the free plan it held a build in its queue, for over an hour at
  busy times, before sending it to Apple. If the wait passes the step's 60
  minutes, check TestFlight before rerunning, since the upload itself may
  have gone through.
- **Native build cache**: a cold iOS build takes about 20 minutes, mostly
  Xcode compiling the third-party native modules (React Native core is
  prebuilt). The build runs with ccache (`USE_CCACHE=1`), and `actions/cache`
  restores its objects from the last native build, so C/C++/Objective-C files
  that didn't change aren't recompiled. Swift isn't cached. GitHub evicts
  caches unused for 7 days, and Expo/React Native upgrades change most inputs,
  so those builds stay cold.
- **Desktop fingerprint**: a hash of the per-task file inputs and locked
  dependency versions that `turbo run build --filter=@kompose/electron
  --dry=json` reports for the Electron build and the workspace packages it
  bundles. It changes with the Electron sources, `packages/desktop`,
  `electron-builder.yml`, `build/`, and Electron's dependencies, but not with
  root tooling bumps. The UI is the hosted web app, so web changes never need
  a new binary. A rollback to an earlier shell ships as a new patch release.
- **Desktop version**: the next patch after the latest GitHub release
  (`semver --increment patch`), injected with `-c.extraMetadata.version`. No
  version-bump commits.
- **Desktop publishing**: the caller holds the release slot across the whole
  reusable workflow so all platforms build the same version. The Windows and
  Linux jobs have read-only repository access. The macOS job collects their
  installers and update manifests, signs and notarizes the Mac build, and
  publishes the combined draft only after Gatekeeper accepts it.

### Retrying

Rerun the failed jobs, or run the workflow from the Actions tab
(`workflow_dispatch`). Targets that already shipped are skipped because their
markers moved. A desktop run that fails after uploading leaves a draft release;
the rerun reuses it under the same version. If another run published that
version in the meantime, rerun **all** jobs so the desktop version and
fingerprint checks run again.

Rerunning an old run can't put a target back on older code: its jobs skip any
target whose tag is on a newer commit. To roll back, merge a revert. It is a
new commit on `main`, so it ships like any other change.

To inspect the markers locally, run `git fetch --tags --force`. Plain
`git fetch --tags` doesn't update tags that already exist locally, and every
`shipped/*` tag moves.

### Testing workflow changes

The release workflow only runs on `main`, so a mistake there shows up in a
real release. Before merging:

1. Run `actionlint` locally (`brew install actionlint shellcheck`). CI runs it
   too.
2. Run each new step's exact command locally against real inputs, e.g. a
   staged deployment URL for a `vercel` call. CLI flag handling (such as
   `vercel curl` passing its flags through to curl) only shows up when run.
3. For behaviour that only exists on a runner (caches, Xcode, ccache), push a
   temporary `workflow_dispatch` workflow containing just those steps to a
   `tmp/` branch, run it with `gh workflow run <file> --ref tmp/<name>`, then
   delete the branch and any caches it saved (`gh cache delete`).

Wait for a run with `gh run watch <id> --exit-status` (in the background)
rather than polling `gh run view`.

## Migrations: expand only

Migrations run before the new web deployment takes traffic, and the previous
deployment, older iOS binaries, and older desktop shells keep calling the API.
So a PR should only expand the schema: add tables, nullable or defaulted
columns, indexes.

To remove or tighten something:

1. Ship the code that stops using the old shape (and, for NOT NULL, the
   backfill).
2. Once no shipped client depends on it, ship the destructive migration in its
   own PR.

CI runs `bun run db:check`. It fails when `drizzle-kit check` reports a problem
or warns that the schema differs from the committed migrations (run
`bun run db:generate --name <what-it-does>` and commit the result).

`DATABASE_URL` for the migration step should be a direct connection or
Supabase's session pooler (port 5432), not the transaction pooler (port 6543).

## Security (public repo)

- **Fork PRs:** they run `ci.yml` (the only workflow they can trigger) with a
  read-only `GITHUB_TOKEN` and no secrets. Workflows from anyone outside the
  repo need approval before they run. No workflow uses `pull_request_target`
  or `workflow_run`, the triggers that hand secrets to fork code.
- **Production secrets:** the `production` environment only deploys from
  `main`, and `main` requires a PR with passing CI.
- **Supply chain:** every action is pinned to a commit SHA. The repo setting
  requires this, and only GitHub-owned actions, `oven-sh/setup-bun`, and
  `maxim-lobanov/setup-xcode` are allowed. CLIs that receive secrets (vercel,
  eas-cli, semver) run at exact versions. Everything else runs from the main
  lockfile, and Bun skips untrusted install scripts. Dependabot keeps the
  action pins current.
- **Least privilege:** workflows default to `contents: read`; only the release
  jobs that push tags or releases get `contents: write`. Each secret is set
  only on the steps that use it.
- **Detection:** secret scanning with push protection, Dependabot alerts, and
  private vulnerability reporting are enabled.

## One-time setup

### GitHub environment and secrets

Create an environment named `production` (Settings → Environments). Add
required reviewers there if you ever want to approve releases by hand.

| Secret (environment `production`) | Value / how to get it |
| --- | --- |
| `VERCEL_TOKEN` | vercel.com → Account Settings → Tokens |
| `VERCEL_ORG_ID` | `orgId` in `.vercel/project.json` (after `vercel link`) |
| `VERCEL_PROJECT_ID` | `projectId` in `.vercel/project.json` |
| `DATABASE_URL` | Production Postgres: direct connection or Supabase session pooler (port 5432) |
| `EXPO_TOKEN` | expo.dev → Account Settings → Access Tokens (a robot user token is best) |
| `CSC_LINK` | Export "Developer ID Application: Nathan Colosimo (B8R99NL6HM)" with its private key from Keychain Access as a `.p12`, then `base64 -i cert.p12 \| pbcopy` |
| `CSC_KEY_PASSWORD` | The password you set when exporting the `.p12` |
| `APPLE_API_KEY_P8` | Contents of the App Store Connect API key (`AuthKey_XXXX.p8`, the same key `.env.release` pointed to): `pbcopy < AuthKey_XXXX.p8`. It notarizes the desktop app and uploads the iOS binary, so it needs the Developer role or higher |
| `APPLE_API_KEY_ID` | That key's ID |
| `APPLE_API_ISSUER` | The issuer ID shown above the key list in App Store Connect → Users and Access → Integrations |

Repository-level (Settings → Secrets and variables → Actions), used by both
workflows:

| Name | Kind | Value |
| --- | --- | --- |
| `TURBO_TOKEN` | secret | A Vercel token (the same kind as `VERCEL_TOKEN`) |
| `TURBO_TEAM` | variable | Your Vercel team slug (`nathan-colosimo`) |

With the GitHub CLI:

```bash
gh secret set VERCEL_TOKEN --env production
gh secret set CSC_LINK --env production < <(base64 -i cert.p12)
gh secret set APPLE_API_KEY_P8 --env production < AuthKey_XXXX.p8
gh secret set TURBO_TOKEN
gh variable set TURBO_TEAM --body nathan-colosimo
```

### Vercel

- Keep Git deployments disabled until preview environments exist.
- `BETTER_AUTH_SECRET_V2` is Better Auth's only key, and Production must have
  it. To replace it, put the new key first in `secrets` with a higher version
  and keep the old entry. Users sign in again. Each account's tokens move to
  the new key at their next refresh. The JWT signing key never moves by
  itself: set `expires_at` on its `jwks` row. Once that time has passed, the
  next token request creates a new key. The old public key is served for 30
  more days. Tokens signed with it last at most 10 hours (ID tokens; access
  tokens last 15 minutes), so the old row can be deleted after that. Remove
  the old entry when no account token and no unexpired `jwks.private_key` (a
  JSON string) still carries its `$ba$<version>$` tag.
- `DATABASE_CA_CERT` is Supabase's root certificate (`prod-ca-2021.crt`, from
  Database Settings → SSL Configuration), which expires on 2031-04-26. It
  isn't a secret. Without it, and with no `sslmode` in `DATABASE_URL`, the app
  connects to Postgres unencrypted, which Supabase refuses while "Enforce SSL"
  is on. The migration step reads the same certificate from
  `packages/db/supabase-ca.crt`, so replace both when it changes.
- A deployment keeps the variables it was built with. Removing one takes
  effect at the next deploy.

### EAS

- `EXPO_PUBLIC_SERVER_URL` must exist in the EAS `production` environment
  (plaintext); `eas update` and `eas build` both read it.
- iOS signing credentials and the build number stay managed by EAS. The
  upload to App Store Connect doesn't go through EAS (see "Uploading" above).
- **A new iOS capability needs one run by hand.** The release build uses the
  provisioning profile stored on EAS and doesn't sign in to Apple, so it can't
  add a capability (HealthKit was the first). Before merging a change that adds
  an entitlement to `apps/native/app.json`:
  1. Tick the capability on the app's identifier in the
     [Apple developer console](https://developer.apple.com/account/resources/identifiers/list)
     and save. Leave Sign In with Apple ticked.
  2. On that branch, in `apps/native`, run
     `EXPO_NO_CAPABILITY_SYNC=1 bunx eas-cli@<version> credentials -p ios`.
     Choose `production`, sign in to Apple, then "Build Credentials" and "All:
     Set up all the required credentials". Reuse the certificate and the
     profile. It reports the old profile as no longer valid and updates it.
- **A new app extension needs the same run.** The widget extension
  (`apps/native/targets/widget`) is its own
  identifier, `com.nathancolosimo.kompose.widgets`, with its own provisioning
  profile, and shares the App Group `group.com.nathancolosimo.kompose` with
  the app. Tick App Groups on both identifiers and assign the group, then run
  the command above; it sets up credentials for each target in turn.
- **Keep `EXPO_NO_CAPABILITY_SYNC=1` on any EAS command you run signed in to
  Apple.** Without it EAS tries to switch off Sign In with Apple, because the
  app's entitlements don't list it (the app signs in with Apple through the
  browser). Apple refuses, and the whole capability update fails with it.

### First run

Missing marker tags count as "changed", so a run with no `shipped/*` tags
ships every target. To start from a known state instead (when re-creating
the workflow, say), first tag the commit that is live with each
`shipped/*` tag; `release.yml` shows how the two fingerprints in the tag
messages are computed.

## Xcode version

iOS builds run on GitHub's `xcode-27` runner with Xcode 27.1, pinned by the
`setup-xcode` step in `release.yml`. That is the Xcode in Expo's SDK 58 build
image (`sdk-58`). App Store Connect rejects uploads built with an SDK older than
iOS 27 from April 2027 (warning ITMS-90725 until then). The iOS 27 SDK needs
the UIKit scene life cycle, which the SDK 58 template already uses
(`SceneDelegate`). Move the pin with Expo's image for the SDK
([runner image](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md),
[Expo images](https://docs.expo.dev/build-reference/infrastructure/)).

actionlint doesn't know the `xcode-27` label or `concurrency.queue` yet, so
`.github/actionlint.yaml` allows them. Remove each entry once an actionlint
release knows it.
