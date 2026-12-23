import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { electronClient } from "@better-auth/electron/client";
import type {
  DesktopAlert,
  DesktopBridge,
  DesktopCommandBarShortcutPresetId,
  DesktopInvokeMethod,
  DesktopTaskSelection,
} from "@kompose/desktop";
import {
  DESKTOP_COMMAND_BAR_MAX_HEIGHT,
  desktopChannel,
  desktopCommandBarShortcutPresets,
  ELECTRON_AUTH_CLIENT_ID,
  ELECTRON_AUTH_SCHEME,
} from "@kompose/desktop";
import { createAuthClient } from "better-auth/client";
import Conf from "conf";
import type {
  BrowserWindowConstructorOptions,
  Point,
  Rectangle,
} from "electron";
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  nativeTheme,
  screen,
  session,
  shell,
  Tray,
} from "electron";
import type { AppUpdater } from "electron-updater";
import iconPath from "../build/icons/icon.png?asset";
import { calendarLinkDate, calendarLinkFromArgs } from "./calendar-link";

/**
 * Add macOS keychain CAs to Node TLS so the token exchange trusts the same
 * certificates as the windows. Keychain reads take ~15 ms, so this runs after
 * window creation.
 */
function trustSystemCertificates() {
  tls.setDefaultCACertificates([
    ...tls.getCACertificates("default"),
    ...tls.getCACertificates("system"),
  ]);
}

const isMac = process.platform === "darwin";
const here = dirname(fileURLToPath(import.meta.url));
const serverURL = app.isPackaged
  ? "https://kompose.dev"
  : (process.env.KOMPOSE_SERVER_URL ?? "https://local.kompose.dev");
const serverOrigin = new URL(serverURL).origin;
const MAIN_WINDOW = { height: 840, minHeight: 480, minWidth: 720, width: 1280 };
const COMMAND_BAR = { height: 80, minHeight: 56, width: 480 };

app.setName("Kompose");
// Development builds keep their own profile so they never touch release sessions.
app.setPath(
  "userData",
  join(app.getPath("appData"), app.isPackaged ? "Kompose" : "Kompose Dev")
);

// The main window's page tells alerts when they're due. Once it has been
// hidden for a minute, its timers would run only once a minute.
app.commandLine.appendSwitch("disable-features", "IntensiveWakeUpThrottling");
// Windows shows notifications only for the ID of the Start menu shortcut,
// which the installer takes from electron-builder.yml's appId.
app.setAppUserModelId("com.nathancolosimo.kompose");

let mainWindow: BrowserWindow | null = null;
let commandWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let mainWasFocused = false;
// Set when the popup opened over a hidden app and kept the main window out.
let restoreMainOnActivate = false;
// The popup loads hidden at startup; keep the requested visibility while it paints.
let commandBarReady = false;
let commandBarRequested = false;
let pendingSelection: DesktopTaskSelection | string | null = null;
let selectionListenerReady = false;
let readyUpdate: string | null = null;
let updater: AppUpdater | null = null;
// Where the popup's top-left belongs while shown. Growing near the bottom of
// the display shifts the window up without moving this anchor.
let commandBarAnchor: Point | undefined;
// Where main last placed the popup, so a user drag can be told apart.
let commandBarPlaced: Point | undefined;
let commandBarDragged = false;
const settings = new Conf<{
  commandBarPosition?: Point;
  hasSaidItKeepsRunning?: boolean;
  keepRunning: boolean;
  mainWindow?: { bounds: Rectangle; maximized: boolean };
  shortcut: DesktopCommandBarShortcutPresetId;
}>({
  configName: "settings",
  cwd: app.getPath("userData"),
  defaults: { keepRunning: true, shortcut: "cmd_or_ctrl_shift_k" },
});

function appURL(route: string) {
  return `${serverURL}${route}`;
}
function isAppURL(url: string) {
  return URL.parse(url)?.origin === serverOrigin;
}

/** Copy the session from Better Auth's token exchange into the windows' cookie store. */
async function adoptSessionCookies(response: Response) {
  for (const header of response.headers.getSetCookie()) {
    const [pair = "", ...parts] = header.split(";");
    const separator = pair.indexOf("=");
    const attributes = new Map(
      parts.map((part) => {
        const [key = "", ...value] = part.trim().split("=");
        return [key.toLowerCase(), value.join("=")];
      })
    );
    const maxAge = attributes.get("max-age");
    const expires = attributes.get("expires");
    let expirationDate: number | undefined;
    if (maxAge) {
      expirationDate = Date.now() / 1000 + Number(maxAge);
    } else if (expires) {
      expirationDate = Date.parse(expires) / 1000;
    }
    // biome-ignore lint/performance/noAwaitInLoops: A handful of auth cookies.
    await session.defaultSession.cookies.set({
      expirationDate,
      httpOnly: attributes.has("httponly"),
      name: pair.slice(0, separator).trim(),
      path: attributes.get("path") || "/",
      sameSite: "lax",
      secure: attributes.has("secure"),
      url: serverURL,
      value: pair.slice(separator + 1).trim(),
    });
  }
}

// The browser signs in and hands back a PKCE code through the auth URL scheme;
// the plugin exchanges it here. Registered before readiness, as Better Auth
// requires. This also takes the single-instance lock.
createAuthClient({
  baseURL: serverURL,
  plugins: [
    electronClient({
      clientID: ELECTRON_AUTH_CLIENT_ID,
      cookiePrefix: "kompose",
      protocol: { scheme: ELECTRON_AUTH_SCHEME },
      signInURL: appURL("/login"),
      // The session lives in Chromium's cookie store, not the plugin's.
      storage: { getItem: () => null, setItem: () => undefined },
      userImageProxy: { enabled: false },
    }),
    {
      fetchPlugins: [
        {
          hooks: {
            async onSuccess({ request, response }) {
              if (!request.url.toString().endsWith("/electron/token")) {
                return;
              }
              await adoptSessionCookies(response);
              commandWindow?.reload();
              mainWindow?.loadURL(appURL("/dashboard"));
              showMain();
            },
          },
          id: "kompose-session",
          name: "Kompose session",
        },
      ],
      id: "kompose-session",
    },
  ],
}).setupMain({
  bridges: true,
  csp: false,
  getWindow: () => mainWindow,
  scheme: true,
});

/** Only allow http(s)/mailto URLs without embedded credentials. */
function openExternal(url: string) {
  const parsed = URL.parse(url);
  if (
    parsed &&
    ["https:", "http:", "mailto:"].includes(parsed.protocol) &&
    !(parsed.username || parsed.password)
  ) {
    shell.openExternal(parsed.toString()).catch(() => undefined);
  }
}

// Windows stay on the app origin; new windows and other sites open in the browser.
app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (!isAppURL(url)) {
      event.preventDefault();
      openExternal(url);
    }
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on(
    "did-fail-load",
    (_loadEvent, code, description, url, isMainFrame) => {
      // -3 is an aborted load, such as a navigation replacing another.
      if (isMainFrame && code !== -3 && isAppURL(url)) {
        contents.loadURL(offlinePage(url, description));
      }
    }
  );
});

function offlinePage(retryURL: string, reason: string) {
  const html = `<!doctype html><meta charset="utf-8"><title>Kompose</title>
<style>
  :root { color-scheme: light dark }
  body {
    margin: 0;
    display: grid;
    place-items: center;
    min-height: 100vh;
    font: 14px/1.5 system-ui, sans-serif;
    letter-spacing: -.012em;
    text-align: center;
    color: light-dark(#151515, #f7f7f7);
    background: light-dark(#fdfdfd, #000);
  }
  p { margin: 0 0 16px; color: light-dark(#595959, #afafaf) }
  button {
    font: inherit;
    font-weight: 500;
    background: light-dark(#151515, #f7f7f7);
    color: light-dark(#fff, #000);
    border: none;
    border-radius: 10px;
    padding: 9px 18px;
    cursor: pointer;
  }
  @media (max-height: 160px) {
    main { display: flex; align-items: center; gap: 12px }
    p { margin: 0 }
    button { flex: none }
  }
</style>
<main>
  <p>Kompose can't reach the server (${reason}).</p>
  <button>Try again</button>
</main>
<script>
  function retry() { location.replace(${JSON.stringify(retryURL)}) }
  document.querySelector("button").addEventListener("click", retry)
  addEventListener("online", retry)
</script>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createAppWindow(
  options: BrowserWindowConstructorOptions,
  route: string
) {
  const window = new BrowserWindow({
    ...options,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: join(here, "../preload/index.cjs"),
      sandbox: true,
    },
  });
  window.loadURL(appURL(route));
  return window;
}

/** Clamp bounds into the nearest display's work area so no window is lost offscreen. */
function fitOnScreen(bounds: Rectangle, minHeight: number, minWidth: number) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(area.width, Math.max(minWidth, bounds.width));
  const height = Math.min(area.height, Math.max(minHeight, bounds.height));
  const clamp = (value: number, start: number, free: number) =>
    Math.round(Math.max(start, Math.min(value, start + free)));
  return {
    height: Math.round(height),
    width: Math.round(width),
    x: clamp(bounds.x, area.x, area.width - width),
    y: clamp(bounds.y, area.y, area.height - height),
  };
}

/**
 * Whether the desktop shows tray icons. On Linux some don't, such as GNOME,
 * and Electron doesn't say.
 */
function hasTray() {
  if (process.platform !== "linux") {
    return true;
  }
  try {
    const answer = execFileSync(
      "dbus-send",
      [
        "--session",
        "--print-reply",
        "--dest=org.kde.StatusNotifierWatcher",
        "/StatusNotifierWatcher",
        "org.freedesktop.DBus.Properties.Get",
        "string:org.kde.StatusNotifierWatcher",
        "string:IsStatusNotifierHostRegistered",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1000 }
    );
    return answer.includes("boolean true");
  } catch {
    return false;
  }
}

/** Only while the window is closed: the way back to it, and how to quit. */
function showTray() {
  // Without the wide edge around the mark, which is small enough in a tray.
  const icon = nativeImage
    .createFromPath(iconPath)
    .crop({ height: 376, width: 376, x: 56, y: 76 })
    .resize({ height: 32, width: 32 });
  tray = new Tray(icon);
  tray.setToolTip("Kompose");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { click: showMain, label: "Open Kompose" },
      { click: toggleCommandBar, label: "Open Command Bar" },
      { type: "separator" },
      { click: () => app.quit(), label: "Quit Kompose" },
    ])
  );
  tray.on("click", showMain);
  if (!settings.get("hasSaidItKeepsRunning")) {
    settings.set("hasSaidItKeepsRunning", true);
    // Showing a notice holds up the app until the system answers. Sent at once,
    // a slow answer would also keep the closed window on the screen.
    setTimeout(
      () =>
        notify(
          "Kompose is still running",
          "Open or quit it from its icon in the tray. You can change this in Settings.",
          showMain
        ),
      500
    );
  }
}

function createMainWindow() {
  const saved = settings.get("mainWindow");
  const window = createAppWindow(
    {
      ...MAIN_WINDOW,
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#000000" : "#fdfdfd",
      ...(saved
        ? fitOnScreen(saved.bounds, MAIN_WINDOW.minHeight, MAIN_WINDOW.minWidth)
        : {}),
      title: "Kompose",
      ...(isMac ? { titleBarStyle: "hiddenInset" } : {}),
    },
    "/dashboard"
  );
  window.once("ready-to-show", () => {
    // maximize() also shows the window, so it waits for the first paint too.
    if (saved?.maximized) {
      window.maximize();
    }
    window.show();
  });
  // macOS keeps the app running when its window closes.
  window.on("close", (event) => {
    settings.set("mainWindow", {
      bounds: window.getNormalBounds(),
      maximized: window.isMaximized(),
    });
    if (!quitting && (isMac || (settings.get("keepRunning") && hasTray()))) {
      event.preventDefault();
      window.hide();
      if (!isMac) {
        showTray();
      }
    }
  });
  window.on("closed", () => {
    selectionListenerReady = false;
    mainWindow = null;
    // The hidden shortcut window would otherwise keep the process alive.
    if (!(isMac || quitting)) {
      app.quit();
    }
  });
  window.webContents.on(
    "did-start-navigation",
    (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) {
        selectionListenerReady = false;
      }
    }
  );
  return window;
}

function createCommandWindow() {
  const window = createAppWindow(
    {
      alwaysOnTop: true,
      frame: false,
      ...COMMAND_BAR,
      resizable: false,
      skipTaskbar: true,
      title: "Kompose Command Bar",
      ...(isMac
        ? {
            transparent: true,
            type: "panel",
            vibrancy: "hud",
            visualEffectState: "active",
          }
        : {}),
    },
    "/desktop/command-bar"
  );
  commandBarReady = false;
  window.once("ready-to-show", () => {
    commandBarReady = true;
    if (commandBarRequested) {
      window.show();
      window.focus();
    }
  });
  window.on("blur", hideCommandBar);
  window.on("move", () => {
    const { x, y } = window.getBounds();
    if (x !== commandBarPlaced?.x || y !== commandBarPlaced.y) {
      commandBarAnchor = { x, y };
      commandBarDragged = true;
    }
  });
  window.on("hide", () => {
    commandBarRequested = false;
    if (commandBarDragged && commandBarAnchor) {
      settings.set("commandBarPosition", commandBarAnchor);
      commandBarDragged = false;
    }
  });
  window.on("closed", () => {
    commandBarRequested = false;
    commandWindow = null;
  });
  return window;
}

function placeCommandBar(window: BrowserWindow, height: number) {
  if (!commandBarAnchor) {
    // Not opened yet; keep the size so the first open fits its content.
    window.setSize(COMMAND_BAR.width, Math.max(COMMAND_BAR.minHeight, height));
    return;
  }
  commandBarPlaced = fitOnScreen(
    { ...commandBarAnchor, height, width: COMMAND_BAR.width },
    COMMAND_BAR.minHeight,
    COMMAND_BAR.width
  );
  window.setBounds(commandBarPlaced);
}

function showMain() {
  restoreMainOnActivate = false;
  if (tray) {
    // Later, because this can be the icon's own click.
    setImmediate((icon: Tray) => icon.destroy(), tray);
    tray = null;
  }
  if (!mainWindow) {
    // Shown on ready-to-show, avoiding a blank frame.
    mainWindow = createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function hideCommandBar() {
  commandBarRequested = false;
  commandWindow?.hide();
}
function toggleCommandBar() {
  if (commandBarRequested) {
    dismissCommandBar();
    return;
  }
  mainWasFocused = mainWindow?.isFocused() ?? false;
  // Showing the panel unhides an app hidden with Cmd+H, which would bring the
  // main window back over the current app. Keep it out until Kompose is
  // activated.
  if (isMac && app.isHidden() && mainWindow) {
    mainWindow.hide();
    restoreMainOnActivate = true;
  }
  commandWindow ??= createCommandWindow();
  // Open on the display under the cursor, at the remembered spot when it is there.
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { workArea } = display;
  const saved = settings.get("commandBarPosition");
  commandBarAnchor =
    saved && screen.getDisplayNearestPoint(saved).id === display.id
      ? saved
      : {
          x: workArea.x + (workArea.width - COMMAND_BAR.width) / 2,
          y: workArea.y + workArea.height * 0.25,
        };
  placeCommandBar(commandWindow, commandWindow.getBounds().height);
  commandBarRequested = true;
  if (commandBarReady) {
    commandWindow.show();
    commandWindow.focus();
  }
}
function dismissCommandBar() {
  hideCommandBar();
  // On macOS the panel never activates the app, so focus returns to the
  // previous app by itself. Hiding the app here would also hide the main
  // window, and showing the panel again would unhide it.
  if (mainWasFocused) {
    showMain();
  }
}

function applyShortcut(id: unknown) {
  const preset = desktopCommandBarShortcutPresets.find(
    (entry) => entry.id === id
  );
  if (!preset) {
    throw new Error("Unknown shortcut preset");
  }
  if (globalShortcut.isRegistered(preset.accelerator)) {
    return;
  }
  if (!globalShortcut.register(preset.accelerator, toggleCommandBar)) {
    throw new Error("This shortcut is already in use by another app.");
  }
  // Only this app's registrations are affected; the others are no-ops.
  for (const other of desktopCommandBarShortcutPresets) {
    if (other.id !== preset.id) {
      globalShortcut.unregister(other.accelerator);
    }
  }
  settings.set("shortcut", preset.id);
}

type DesktopEvent = Exclude<keyof DesktopBridge, DesktopInvokeMethod>;
type DesktopEventPayload<K extends DesktopEvent> = DesktopBridge[K] extends (
  callback: (value: infer T) => void
) => unknown
  ? T
  : never;
function send<K extends DesktopEvent>(
  window: BrowserWindow,
  event: K,
  value: DesktopEventPayload<K>
) {
  window.webContents.send(desktopChannel(event), value);
}
/** Register a bridge method for app pages; its argument is untrusted. */
function handle<K extends DesktopInvokeMethod>(
  method: K,
  callback: (
    value: unknown,
    window: BrowserWindow
  ) => Awaited<ReturnType<DesktopBridge[K]>>
) {
  ipcMain.handle(desktopChannel(method), (event, value: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (
      !(window && event.senderFrame) ||
      event.senderFrame !== event.sender.mainFrame ||
      !isAppURL(event.senderFrame.url)
    ) {
      throw new Error("Untrusted desktop request");
    }
    return callback(value, window);
  });
}

// A cold launch or sign-in can precede the authenticated dashboard listener.
function openSelection(selection: DesktopTaskSelection | string) {
  pendingSelection = selection;
  if (!app.isReady()) {
    return;
  }
  hideCommandBar();
  showMain();
  deliverSelection();
}

function deliverSelection() {
  if (!(mainWindow && selectionListenerReady && pendingSelection)) {
    return;
  }
  if (typeof pendingSelection === "string") {
    send(mainWindow, "onOpenCalendarDay", pendingSelection);
  } else {
    send(mainWindow, "onOpenTask", pendingSelection);
  }
  pendingSelection = null;
}

// A notification that is garbage-collected no longer hears its click.
const shownNotices = new Set<Notification>();
/** macOS asks for permission at the first one, and drops that one. */
function notify(title: string, body: string, onClick: () => void) {
  const notice = new Notification({
    // Linux draws a notification's body as markup.
    body:
      process.platform === "linux"
        ? body.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
        : body,
    title,
  });
  shownNotices.add(notice);
  notice.on("click", () => {
    shownNotices.delete(notice);
    onClick();
  });
  notice.on("failed", (_event, error) => {
    shownNotices.delete(notice);
    console.warn("Notification not shown", error);
  });
  notice.show();
}

app.on("open-url", (event, url) => {
  const date = calendarLinkDate(url);
  if (date) {
    event.preventDefault();
    openSelection(date);
  }
});

// Windows and Linux deliver both cold and warm protocol links in argv.
// Better Auth already owns the single-instance lock and the sign-in scheme.
if (process.platform === "win32" && app.isPackaged) {
  // NSIS doesn't register electron-builder's protocols on installation.
  app.setAsDefaultProtocolClient("kompose");
}
if (!isMac) {
  const openCalendar = (args: string[]) => {
    const date = calendarLinkFromArgs(args);
    if (date) {
      openSelection(date);
    }
  };
  openCalendar(process.argv);
  app.on("second-instance", (_event, args) => {
    // Starting it again opens a closed window, also where its icon is missed.
    showMain();
    openCalendar(args);
  });
}

function registerBridge() {
  handle("showMainWindow", () => {
    hideCommandBar();
    showMain();
  });
  handle("getShortcut", () => settings.get("shortcut"));
  handle("getReadyUpdate", () => readyUpdate);
  handle("setTaskListenerReady", (ready, window) => {
    if (window !== mainWindow || typeof ready !== "boolean") {
      return;
    }
    selectionListenerReady = ready;
    deliverSelection();
  });
  handle("setShortcut", (id) => applyShortcut(id));
  handle("dismissCommandBar", () => dismissCommandBar());
  handle("resizeCommandBar", (height, window) => {
    if (
      window !== commandWindow ||
      typeof height !== "number" ||
      !Number.isFinite(height)
    ) {
      return;
    }
    placeCommandBar(window, Math.min(DESKTOP_COMMAND_BAR_MAX_HEIGHT, height));
  });
  // Both windows run our own pages, so the selection is passed through as is.
  handle("openTask", (selection) => {
    openSelection(selection as DesktopTaskSelection);
  });
  handle("showAlert", (alert) => {
    const { body, opens, title } = alert as DesktopAlert;
    notify(title, body, () => openSelection(opens));
  });
  handle("getKeepRunning", () =>
    hasTray() ? settings.get("keepRunning") : null
  );
  handle("setKeepRunning", (keep) =>
    settings.set("keepRunning", keep === true)
  );
  handle("installUpdate", () => {
    if (readyUpdate && updater) {
      quitting = true;
      updater.quitAndInstall();
    }
  });
}

/** Updates download in the background; the web app offers a restart once ready. */
function startAutoUpdates(autoUpdater: AppUpdater) {
  updater = autoUpdater;
  autoUpdater.on("update-downloaded", ({ version }) => {
    readyUpdate = version;
    if (mainWindow) {
      send(mainWindow, "onUpdateReady", version);
    }
  });
  autoUpdater.on("error", (error) =>
    console.warn("Update check failed", error.message)
  );
  const check = () => autoUpdater.checkForUpdates().catch(() => undefined);
  check();
  setInterval(check, 30 * 60_000).unref();
}

/** Defer electron-updater evaluation until after window creation to avoid delaying launch. */
function setUpAutoUpdates() {
  if (!app.isPackaged) {
    return;
  }
  import("electron-updater")
    .then(({ autoUpdater }) => startAutoUpdates(autoUpdater))
    .catch((error: unknown) =>
      console.warn("Update setup failed", String(error))
    );
}

function setUpMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: "appMenu" as const }] : []),
      {
        label: "File",
        submenu: [
          { click: toggleCommandBar, label: "Open Command Bar" },
          { type: "separator" },
          { role: "close" },
          ...(isMac ? [] : [{ role: "quit" as const }]),
        ],
      },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
    ])
  );
}

app
  .whenReady()
  .then(() => {
    session.defaultSession.setPermissionRequestHandler(
      (_contents, _permission, callback) => callback(false)
    );
    registerBridge();
    setUpMenu();
    showMain();
    // macOS can send activate before ready (seen on a Dock launch that restored
    // saved window state), when windows can't be created yet. Listening from
    // here skips that early event; the showMain() above opens the window.
    app.on("activate", showMain);
    // Kept loaded and hidden so the shortcut opens it instantly.
    commandWindow = createCommandWindow();
    // Better Auth can start its token exchange in an earlier ready handler.
    // Install CAs now, before that request's socket connects.
    trustSystemCertificates();
    try {
      applyShortcut(settings.get("shortcut"));
    } catch (error) {
      console.warn(String(error));
    }
    setUpAutoUpdates();
  })
  .catch((error: unknown) => {
    console.error(error);
    app.exit(1);
  });

app.on("did-become-active", () => {
  if (restoreMainOnActivate) {
    showMain();
  }
});
app.on("before-quit", () => {
  quitting = true;
});
app.on("will-quit", () => globalShortcut.unregisterAll());
