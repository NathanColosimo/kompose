import { setupRenderer } from "@better-auth/electron/preload";
import type {
  DesktopBridge,
  DesktopEvent,
  DesktopEventPayload,
  DesktopInvokeMethod,
} from "@kompose/desktop";
import { desktopChannel } from "@kompose/desktop";
import type { IpcRendererEvent } from "electron";
import { contextBridge, ipcRenderer } from "electron";

// Bundled into CommonJS so this preload works with Electron's sandbox enabled.
setupRenderer();

function invoke(method: DesktopInvokeMethod, value?: unknown) {
  return ipcRenderer.invoke(desktopChannel(method), value);
}
function subscribe<K extends DesktopEvent>(
  event: K,
  callback: (value: DesktopEventPayload<K>) => void
) {
  const channel = desktopChannel(event);
  const listener = (_event: IpcRendererEvent, value: DesktopEventPayload<K>) =>
    callback(value);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const desktop: DesktopBridge = {
  changeShortcut: (accelerator) => invoke("changeShortcut", accelerator),
  dismissCommandBar: () => invoke("dismissCommandBar"),
  getReadyUpdate: () => invoke("getReadyUpdate"),
  installUpdate: () => invoke("installUpdate"),
  onOpenCalendarDay: (callback) => subscribe("onOpenCalendarDay", callback),
  onOpenTask: (callback) => subscribe("onOpenTask", callback),
  onUpdateReady: (callback) => subscribe("onUpdateReady", callback),
  openTask: (selection) => invoke("openTask", selection),
  readShortcut: () => invoke("readShortcut"),
  resizeCommandBar: (height) => invoke("resizeCommandBar", height),
  setTaskListenerReady: (ready) => invoke("setTaskListenerReady", ready),
  showMainWindow: () => invoke("showMainWindow"),
};
contextBridge.exposeInMainWorld("komposeDesktop", desktop);
// Enables the Electron drag-region styles in the web app's index.css.
window.addEventListener("DOMContentLoaded", () => {
  document.documentElement.dataset.desktopRuntime = "electron";
  if (process.platform !== "darwin") {
    document.documentElement.dataset.nativeTitleBar = "";
  }
});
