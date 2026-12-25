import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { NavigationState } from "expo-router";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { act, use } from "react";

const device = new Map<string, string>();
mock.module("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  deleteItemAsync: (key: string) => Promise.resolve(device.delete(key)),
  getItem: (key: string) => device.get(key) ?? null,
  setItem: (key: string, value: string) => device.set(key, value),
}));
let appState: (next: string) => void;
mock.module("react-native", () => ({
  AppState: {
    addEventListener: (event: string, listener: typeof appState) => {
      if (event === "change") {
        appState = listener;
      }
      return { remove: mock() };
    },
  },
}));

type Route = NavigationState["routes"][number] & { path?: string };
const nest = (name: string, routes: Route[], index = routes.length - 1) =>
  ({ key: name, name, state: { index, key: name, routes } }) as Route;
/** The app's pages, as the router has them: its tabs, and what is over them. */
const appWith = (tab: Route, over: Route[] = []) =>
  nest("__root", [nest("(tabs)", [tab]), ...over]);
const tasks: Route = { key: "tasks:0", name: "index", path: "/" };
const task: Route = { key: "t:1", name: "task/[id]", params: { id: "1" } };

let pages: Route;
let drawing: Route;
mock.module("expo-router", () => ({
  useNavigationContainerRef: () => ({
    dispatchSync: ({ payload }: { payload: NavigationState }) => {
      [pages] = payload.routes as Route[];
    },
    getRootState: () => ({ index: 0, routes: [pages] }),
  }),
  useRoute: () => drawing,
}));
const { useHoldsWords, useStoredState } = await import(
  "../hooks/use-kept-state"
);
const { useUnsavedWords } = await import("./unsaved-words");

const typed = new Map<string, [string, (title: string) => void]>();
function Page({ route }: { route: Route }) {
  drawing = route;
  const [title, setTitle] = useStoredState("title", "");
  useHoldsWords("form", title !== "");
  typed.set(route.name, [title, setTitle]);
  return null;
}
const leaves = ({ state, ...route }: Route): Route[] =>
  state ? (state.routes as Route[]).flatMap(leaves) : [route];
function App({ user }: { user: string }) {
  return useUnsavedWords(user)
    ? leaves(pages).map((route) => <Page key={route.key} route={route} />)
    : null;
}

let slow: Promise<null> | null = null;
/** While it waits, React starts the first drawing over. */
function Slow() {
  return slow && use(slow);
}

let root: { render: (tree: ReactNode) => void; unmount: () => void };
let store: ReturnType<typeof createStore>;
const draw = (user: string) =>
  act(async () => {
    root.render(
      <Provider store={store}>
        <App user={user} />
        <Slow />
      </Provider>
    );
    await slow;
  });
/** A new process, on the pages the app starts with. */
async function start(user: string, at: Route) {
  await act(() => root?.unmount());
  root = require("react-dom/client").createRoot({
    nodeType: 9,
    addEventListener: mock(),
  });
  typed.clear();
  store = createStore();
  pages = at;
  await draw(user);
}
const type = (on: string, title: string) =>
  act(() => typed.get(on)?.[1](title));
const read = (on: string) => typed.get(on)?.[0];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
  device.clear();
});
afterEach(async () => {
  await act(() => root.unmount());
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

async function leaveWithWordsOnTask() {
  await start("A", appWith(tasks, [task]));
  await type("task/[id]", "Typed");
  appState("background");
}

test("words come back on their page once, and to nobody else", async () => {
  await leaveWithWordsOnTask();
  const copy = [...device];
  await start("A", appWith(tasks));
  expect(read("task/[id]")).toBe("Typed");
  expect(device.size).toBe(0);
  await start("A", appWith(tasks));
  expect(read("task/[id]")).toBeUndefined();

  for (const [key, value] of copy) {
    device.set(key, value);
  }
  await start("B", appWith(tasks));
  expect(read("task/[id]")).toBeUndefined();
  expect(device.size).toBe(0);
});

test("words come back when the first drawing is started over", async () => {
  await leaveWithWordsOnTask();
  slow = Promise.resolve(null);
  await start("A", appWith(tasks));
  slow = null;
  expect(read("task/[id]")).toBe("Typed");
});

test("words saved, a day old or broken don't come back", async () => {
  await leaveWithWordsOnTask();
  await type("task/[id]", "");
  appState("active");
  appState("background");
  expect(device.size).toBe(0);

  const { now } = Date;
  await leaveWithWordsOnTask();
  Date.now = () => now() + 25 * 60 * 60 * 1000;
  await start("A", appWith(tasks));
  Date.now = now;
  expect(read("task/[id]")).toBeUndefined();

  await leaveWithWordsOnTask();
  device.set([...device.keys()][0], "{");
  await start("A", appWith(tasks));
  expect(read("index")).toBe("");
  expect(device.size).toBe(0);
});

test("nothing is written of a page nothing was typed on", async () => {
  await start("A", appWith(tasks, [task]));
  appState("background");
  expect(device.size).toBe(0);
});

test("a start by a link opens it, unless an editor has words", async () => {
  const linked = appWith({ key: "calendar:0", name: "calendar", path: "/c" });
  await leaveWithWordsOnTask();
  await start("A", linked);
  expect(read("task/[id]")).toBe("Typed");
  expect(read("calendar")).toBeUndefined();

  await start("A", appWith(tasks));
  await type("index", "In the card");
  appState("background");
  await start("A", linked);
  expect([...typed.keys()]).toEqual(["calendar"]);
  // The tab is opened later, and is a new one.
  pages = appWith({ ...tasks, key: "tasks:1" });
  await draw("A");
  expect(read("index")).toBe("In the card");
});
