import path from "node:path";
import tls from "node:tls";
import { electronClient } from "@better-auth/electron/client";
import geist from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?inline";
import type {
  DesktopBridge,
  DesktopEvent,
  DesktopEventPayload,
  DesktopInvokeMethod,
  DesktopTaskSelection,
} from "@kompose/desktop";
import {
  DESKTOP_COMMAND_BAR_MAX_HEIGHT,
  DESKTOP_DEFAULT_SHORTCUT,
  desktopChannel,
  ELECTRON_AUTH_CLIENT_ID,
  ELECTRON_AUTH_SCHEME,
} from "@kompose/desktop";
import { createAuthClient } from "better-auth/client";
import Conf from "conf";
import type {
  BrowserWindowConstructorOptions,
  MenuItemConstructorOptions,
  Point,
  Rectangle,
} from "electron";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  session,
  shell,
} from "electron";
import type { AppUpdater } from "electron-updater";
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
const serverURL = app.isPackaged
  ? "https://kompose.dev"
  : (process.env.KOMPOSE_SERVER_URL ?? "https://local.kompose.dev");
const serverOrigin = new URL(serverURL).origin;
// Wide enough that a week's columns hold a task with its checkbox and times.
const MAIN_WINDOW = { height: 960, minHeight: 480, minWidth: 720, width: 1536 };
const COMMAND_BAR = { height: 80, minHeight: 56, width: 480 };
const COMMAND_BAR_ROUTE = "/desktop/command-bar";

app.setName("Kompose");
// Development builds keep their own profile so they never touch release sessions.
app.setPath(
  "userData",
  path.join(app.getPath("appData"), app.isPackaged ? "Kompose" : "Kompose Dev")
);

let mainWindow: BrowserWindow | null = null;
let commandWindow: BrowserWindow | null = null;
let quitting = false;
let mainWasFocused = false;
// Set when the popup opened over a hidden app and kept the main window out.
let restoreMainOnActivate = false;
// The popup loads hidden at startup; keep the requested visibility while it paints.
let commandBarReady = false;
let commandBarRequested = false;
let pendingSelection: DesktopTaskSelection | string | null = null;
let selectionListenerReady = false;
let readyUpdate: { updater: AppUpdater; version: string } | null = null;
// Where the popup's top-left belongs while shown. Growing near the bottom of
// the display shifts the window up without moving this anchor.
let commandBarAnchor: Point | undefined;
// Where main last placed the popup, so a user drag can be told apart.
let commandBarPlaced: Point | undefined;
let commandBarDragged = false;
// As its page measured it, before the zoom.
let commandBarHeight = COMMAND_BAR.height;
const settings = new Conf<{
  commandBarPosition?: Point;
  commandBarShortcut: string;
  mainWindow?: { bounds: Rectangle; maximized: boolean };
}>({
  configName: "settings",
  cwd: app.getPath("userData"),
  defaults: { commandBarShortcut: DESKTOP_DEFAULT_SHORTCUT },
});
let shortcut = settings.get("commandBarShortcut");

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
    // oxlint-disable-next-line no-await-in-loop -- a handful of auth cookies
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
              void mainWindow?.loadURL(appURL("/dashboard"));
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
    shell.openExternal(parsed.toString()).catch(() => {
      console.warn("Could not open external link");
    });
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
  // Electron asks nothing by itself: the window just wouldn't close.
  contents.on("will-prevent-unload", (event) => {
    const leaves = dialog.showMessageBoxSync({
      buttons: ["Stay", "Leave"],
      cancelId: 0,
      defaultId: 0,
      detail: "If you leave now, they're lost.",
      message: "Some changes aren't saved yet.",
      type: "warning",
    });
    if (leaves) {
      event.preventDefault();
    } else {
      const stay = () => {
        quitting = false;
        showMain();
      };
      // Quitting closes the main window even if the shortcut window stays.
      if (quitting && mainWindow && contents !== mainWindow.webContents) {
        mainWindow.once("closed", stay);
      } else {
        stay();
      }
    }
  });
  // Electron shows no menu for text by itself. Where the page has its own, such
  // as a task's, this event isn't sent.
  contents.on(
    "context-menu",
    (
      _menuEvent,
      {
        dictionarySuggestions,
        editFlags,
        isEditable,
        linkURL,
        selectionText,
        x,
        y,
      }
    ) => {
      const items: MenuItemConstructorOptions[] = dictionarySuggestions.map(
        (word) => ({
          click: () => contents.replaceMisspelling(word),
          label: word,
        })
      );
      if (items.length > 0) {
        items.push({ type: "separator" });
      }
      if (linkURL) {
        items.push({
          click: () => {
            void clipboard.writeText(linkURL);
          },
          label: "Copy Link",
        });
      }
      if (isEditable) {
        items.push(
          { enabled: editFlags.canCut, role: "cut" },
          { enabled: editFlags.canCopy, role: "copy" },
          { enabled: editFlags.canPaste, role: "paste" },
          { type: "separator" },
          { role: "selectAll" }
        );
      } else if (selectionText.trim()) {
        items.push({ role: "copy" });
      }
      if (items.length > 0) {
        Menu.buildFromTemplate(items).popup({ x, y });
      }
    }
  );
  contents.on(
    "did-fail-load",
    (_loadEvent, code, description, url, isMainFrame) => {
      // -3 is an aborted load, such as a navigation replacing another.
      if (isMainFrame && code !== -3 && isAppURL(url)) {
        console.warn("Page did not load", description);
        void contents.loadURL(offlinePage(url));
      }
    }
  );
});

/** Looks like the web app's own page for a session that can't load, which it can't fetch here. */
function offlinePage(retryURL: string) {
  const html = `<!doctype html><meta charset="utf-8"><title>Kompose</title>
<style>
  @font-face { font-family: Geist; font-weight: 100 900; src: url(${geist}) }
  :root { color-scheme: light dark }
  body {
    margin: 0;
    display: grid;
    place-items: center;
    min-height: 100vh;
    font: 14px/20px Geist, sans-serif;
    letter-spacing: -.012em;
    text-align: center;
    color: light-dark(#151515, #f7f7f7);
    background: light-dark(#fdfdfd, #000);
  }
  p { margin: 0 0 12px }
  button {
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: 8px;
    font: 500 12px Geist, sans-serif;
    letter-spacing: inherit;
    color: light-dark(#fff, #000);
    background: light-dark(#151515, #f7f7f7);
    cursor: pointer;
  }
  button:hover { opacity: .8 }
  @media (max-height: 160px) {
    main { display: flex; align-items: center; gap: 12px }
    p { margin: 0 }
    button { flex: none }
  }
</style>
<main>
  <p>Couldn't reach Kompose. Check your connection and try again.</p>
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
      preload: path.join(import.meta.dirname, "../preload/index.cjs"),
      sandbox: true,
    },
  });
  void window.loadURL(appURL(route));
  return window;
}

const clamp = (value: number, start: number, free: number) =>
  Math.round(Math.max(start, Math.min(value, start + free)));

/** Clamp bounds into the nearest display's work area so no window is lost offscreen. */
function fitOnScreen(bounds: Rectangle, minHeight: number, minWidth: number) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(area.width, Math.max(minWidth, bounds.width));
  const height = Math.min(area.height, Math.max(minHeight, bounds.height));
  return {
    height: Math.round(height),
    width: Math.round(width),
    x: clamp(bounds.x, area.x, area.width - width),
    y: clamp(bounds.y, area.y, area.height - height),
  };
}

function createMainWindow() {
  const saved = settings.get("mainWindow");
  const { height, minHeight, minWidth, width } = MAIN_WINDOW;
  const area = screen.getPrimaryDisplay().workArea;
  const centered = {
    height,
    width,
    x: area.x + (area.width - width) / 2,
    y: area.y + (area.height - height) / 2,
  };
  const window = createAppWindow(
    {
      ...fitOnScreen(saved?.bounds ?? centered, minHeight, minWidth),
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#000000" : "#fdfdfd",
      minHeight,
      minWidth,
      title: "Kompose",
      // In the middle of the web app's 48px top row.
      ...(isMac
        ? {
            titleBarStyle: "hiddenInset",
            trafficLightPosition: { x: 17, y: 16 },
          }
        : {}),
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
    if (isMac && !quitting) {
      event.preventDefault();
      window.hide();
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
    COMMAND_BAR_ROUTE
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

function placeCommandBar(window: BrowserWindow) {
  // Zooming the main window zooms the popup's page too, but not its window.
  const zoom = window.webContents.getZoomFactor();
  const height = Math.ceil(commandBarHeight * zoom);
  const width = Math.round(COMMAND_BAR.width * zoom);
  if (!commandBarAnchor) {
    // Not opened yet; keep the size so the first open fits its content.
    window.setSize(width, Math.max(COMMAND_BAR.minHeight, height));
    return;
  }
  commandBarPlaced = fitOnScreen(
    { ...commandBarAnchor, height, width },
    COMMAND_BAR.minHeight,
    width
  );
  window.setBounds(commandBarPlaced);
}

function showMain() {
  restoreMainOnActivate = false;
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
          x:
            workArea.x +
            (workArea.width -
              COMMAND_BAR.width * commandWindow.webContents.getZoomFactor()) /
              2,
          y: workArea.y + workArea.height * 0.25,
        };
  placeCommandBar(commandWindow);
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

/** Take the new keys before letting go of the old ones, so a refusal changes nothing. */
function changeShortcut(accelerator: string) {
  if (globalShortcut.isRegistered(accelerator)) {
    return true;
  }
  if (!globalShortcut.register(accelerator, toggleCommandBar)) {
    return false;
  }
  if (accelerator !== shortcut) {
    globalShortcut.unregister(shortcut);
    shortcut = accelerator;
    settings.set("commandBarShortcut", accelerator);
  }
  return true;
}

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
  const registered = app.setAsDefaultProtocolClient("kompose");
  if (!registered) {
    console.warn("Could not register Kompose calendar links on Windows");
  }
}
if (!isMac) {
  const openCalendar = (args: string[]) => {
    const date = calendarLinkFromArgs(args);
    if (date) {
      openSelection(date);
    }
  };
  openCalendar(process.argv);
  app.on("second-instance", (_event, args) => openCalendar(args));
}

function registerBridge() {
  handle("showMainWindow", () => {
    hideCommandBar();
    showMain();
  });
  handle("readShortcut", () => ({
    accelerator: shortcut,
    works: globalShortcut.isRegistered(shortcut),
  }));
  handle("getReadyUpdate", () => readyUpdate?.version ?? null);
  handle("setTaskListenerReady", (ready, window) => {
    if (window !== mainWindow || typeof ready !== "boolean") {
      return;
    }
    selectionListenerReady = ready;
    deliverSelection();
  });
  handle("changeShortcut", (accelerator) =>
    changeShortcut(String(accelerator))
  );
  handle("dismissCommandBar", dismissCommandBar);
  handle("resizeCommandBar", (height, window) => {
    if (
      window !== commandWindow ||
      typeof height !== "number" ||
      !Number.isFinite(height)
    ) {
      return;
    }
    commandBarHeight = Math.min(DESKTOP_COMMAND_BAR_MAX_HEIGHT, height);
    placeCommandBar(window);
  });
  handle("openTask", (selection) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- both windows run our own pages, so it's passed through as is
    openSelection(selection as DesktopTaskSelection);
  });
  handle("installUpdate", () => {
    if (!readyUpdate) {
      return;
    }
    const { updater } = readyUpdate;
    let failure: Error | undefined;
    const onError = (error: Error) => {
      failure = error;
    };
    quitting = true;
    // It reports a failed install as an event, before it returns.
    updater.once("error", onError);
    updater.quitAndInstall();
    updater.off("error", onError);
    if (failure) {
      quitting = false;
      throw failure;
    }
  });
}

/** Updates download in the background; the web app offers a restart once ready. */
function startAutoUpdates(autoUpdater: AppUpdater) {
  autoUpdater.on("update-downloaded", ({ version }) => {
    readyUpdate = { updater: autoUpdater, version };
    if (mainWindow) {
      send(mainWindow, "onUpdateReady", version);
    }
  });
  autoUpdater.on("error", (error) =>
    console.warn("Update check failed", error.message)
  );
  const check = () => {
    autoUpdater.checkForUpdates().catch(() => undefined);
  };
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
      (_contents, _permission, answer) => answer(false)
    );
    registerBridge();
    setUpMenu();
    showMain();
    // macOS can send activate before ready (seen on a Dock launch that restored
    // saved window state), when windows can't be created yet. Listening from
    // here skips that early event; the showMain() above opens the window.
    app.on("activate", showMain);
    // Kept loaded and hidden so the shortcut opens it instantly. It starts
    // after the main window has loaded, so the two don't compete at launch.
    mainWindow?.webContents.once("did-finish-load", () => {
      commandWindow ??= createCommandWindow();
      // Later loads bring a new release or a sign-in, which the popup needs too.
      mainWindow?.webContents.on("did-finish-load", () => {
        // Not reload(), which would keep the offline page.
        void commandWindow?.loadURL(appURL(COMMAND_BAR_ROUTE));
      });
    });
    // Better Auth can start its token exchange in an earlier ready handler.
    // Install CAs now, before that request's socket connects.
    trustSystemCertificates();
    // Settings says so when the keys are taken.
    globalShortcut.register(shortcut, toggleCommandBar);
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
