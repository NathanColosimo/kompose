# Electron desktop

`apps/electron` is a thin shell around the hosted web app. Its windows load
`https://kompose.dev` (the dashboard and `/desktop/command-bar`), so the desktop
UI matches the web deploy. Chromium caches the web app's hashed chunks on disk
between launches; cache misses still fetch assets. If the
server can't be reached, the window shows a retry page that also reloads once
the network returns.

**The UI stays on the server.** The app was also measured with the UI's files
inside it, and with a service worker that keeps them. Time from starting the
app to the first event, on a stand-in for kompose.dev (20 ms away, 100 Mbps):

| | Usual launch | First launch after a web deploy |
| --- | --- | --- |
| Hosted | 530 ms | 572 ms |
| Inside the app | 472 ms | 475 ms |
| Service worker | 495 ms | 497 ms |

Files inside the app need a desktop release for each web change. The service
worker answered from its own copy first, so the first launch after a deploy
opened the previous version.

The main process owns the native parts: the command bar popup, global
shortcuts, browser sign-in, and updates. `packages/desktop` defines the preload
bridge (`window.komposeDesktop`) that the web app uses for them.

## Run and package

Start the web app as usual (`bun run portless:proxy`, `bun run db:start`,
`bun run dev:web`), then `bun run dev:desktop`. Development windows load
`https://local.kompose.dev` with hot reload; set `KOMPOSE_SERVER_URL` to use
another server. Packaged builds always load `https://kompose.dev`. Main
trusts the macOS keychain in addition to Node's CA list, so the portless
development certificate works without extra setup.

`bun run package:desktop` creates an unsigned, unpacked Apple Silicon app in
`apps/electron/release/mac-arm64` for local testing. Development runs use a
separate `Kompose Dev` profile, so they never share a session with a release.

## Popup and event delivery

The current preload must implement every bridge method. The hosted dashboard
can load before a desktop update installs, so it checks for newer methods
before calling them.

Shortcut presses toggle the popup's requested visibility, even before its first
paint. Dismissal clears that request.

Task selections wait for the dashboard to install its listener and call
`setTaskListenerReady(true)`. Cleanup and main-frame navigation reset readiness.
Only the latest pending selection is kept. Downloaded updates stay in the main
process; the sidebar subscribes to updates, then reads `getReadyUpdate()` so it
also sees an update downloaded before it mounted.

## Releases

Desktop releases are only needed for main-process or preload changes; UI changes
ship with the web deploy.

Releases ship as **Kompose** (`com.nathancolosimo.kompose`), for Apple
Silicon (DMG), x64 Windows (NSIS) and x86-64 Linux (AppImage). Only the Mac
build is signed. On Linux integrate the AppImage into the desktop (for
example, with AppImageLauncher) so the browser can hand sign-in back to
Kompose through its registered URL scheme. Running the file by itself
doesn't install the scheme handlers.

See [ci-cd.md](./ci-cd.md) for release fingerprints, versioning, signing,
notarization, publishing, and retries.

Installed apps check for updates every 30 minutes via electron-updater and
download them in the background. The web app offers a restart; otherwise the
update installs on the next quit.

## Authentication

Google blocks OAuth inside embedded browsers, so sign-in runs in the system
browser through the Better Auth Electron plugin. The login page calls
`window.requestAuth`; the browser completes OAuth, and the browser-side
`electronProxyClient` returns a PKCE code through the
`com.nathancolosimo.kompose:` URL scheme. Main exchanges it at `/electron/token`,
copies the returned session cookies into the windows' cookie store, and reloads
the main window. From then on the windows are ordinary same-origin web pages:
sessions refresh and sign out exactly as on the web.

The browser only starts the SDK's redirect poller when an authorization cookie
is present after OAuth, or after transferring an already signed-in session from
the desktop login URL. Transfer errors appear on the login page with a Try again
button. The button also stays available after transfer in case the app does not open.

After handing off, the browser waits for its tab to lose focus, which is when
the app opens on top. It then counts down 10 seconds and calls `window.close()`.
Browsers only allow that for a tab with one history entry, so after OAuth the
page asks the user to close the tab instead.

Calendar links (`kompose:///calendar?date=YYYY-MM-DD` or
`kompose://calendar?date=YYYY-MM-DD`) use a separate scheme from sign-in.
The latest task or day waits in main until the signed-in dashboard is
listening, including on cold launch.

Account linking opens the normal settings page in the browser and uses Better
Auth's standard `linkSocial`, including WHOOP's generic provider. Use the same
Kompose account in that browser; linked accounts refresh when the app regains
focus.

## Process boundaries

Windows use context isolation, sandboxing, and no Node integration. Bridge calls
are accepted only from the app origin's main frame. Navigation to other origins,
and every new window, opens in the system browser instead. Permission requests
are denied.

See [command-bar.md](./command-bar.md#desktop-global-shortcut-electron) for popup lifecycle, shortcuts, and focus behavior.

The main window reopens where it was last closed, and the popup reopens where it
was last dragged when that spot is on the display under the cursor. Both are
clamped into the display's work area. The popup's height follows its content;
growth near the bottom edge shifts it up until it shrinks again.
