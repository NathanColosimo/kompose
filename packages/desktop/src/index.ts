/** Contract between the Electron main process and the hosted web app. */
export const ELECTRON_AUTH_SCHEME = "com.nathancolosimo.kompose";
export const ELECTRON_AUTH_CLIENT_ID = "kompose-electron";
export const DESKTOP_COMMAND_BAR_MAX_HEIGHT = 520;
/** An Electron accelerator, as every shortcut the two apps pass around. */
export const DESKTOP_DEFAULT_SHORTCUT = "CommandOrControl+Shift+K";
export interface DesktopTaskSelection {
  date?: string;
  requestId: string;
  sidebarView?: "inbox" | "today";
  target: "calendar" | "sidebar";
  taskId: string;
}

/** The hosted web app can run with an older preload. */
export interface DesktopBridge {
  /** False, keeping the old keys, when the system or another app has these. */
  changeShortcut: (accelerator: string) => Promise<boolean>;
  dismissCommandBar: () => Promise<void>;
  getReadyUpdate: () => Promise<string | null>;
  installUpdate: () => Promise<void>;
  onOpenCalendarDay: (callback: (date: string) => void) => () => void;
  /** Delivers a command bar selection to the main window. */
  onOpenTask: (
    callback: (selection: DesktopTaskSelection) => void
  ) => () => void;
  /** Called with the version once an update has downloaded. */
  onUpdateReady: (callback: (version: string) => void) => () => void;
  openTask: (selection: DesktopTaskSelection) => Promise<void>;
  /** `works` is false when the system or another app has the keys. */
  readShortcut: () => Promise<{ accelerator: string; works: boolean }>;
  resizeCommandBar: (height: number) => Promise<void>;
  setTaskListenerReady: (ready: boolean) => Promise<void>;
  showMainWindow: () => Promise<void>;
}
export type DesktopInvokeMethod = {
  [K in keyof DesktopBridge]: K extends `on${string}` ? never : K;
}[keyof DesktopBridge];
/** What the app tells the page. */
export type DesktopEvent = Exclude<keyof DesktopBridge, DesktopInvokeMethod>;
export type DesktopEventPayload<K extends DesktopEvent> = Parameters<
  Parameters<DesktopBridge[K]>[0]
>[0];
export const desktopChannel = (member: keyof DesktopBridge) =>
  `desktop:${member}`;
