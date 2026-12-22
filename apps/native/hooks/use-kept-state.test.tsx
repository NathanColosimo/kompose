import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { StackNavigationState } from "expo-router";
// Load the reducers without the React Native views in expo-router's entry point.
import { StackRouter } from "expo-router/build/react-navigation/routers/StackRouter";
import { isActionHandled } from "expo-router/build/react-navigation/routers/utils";
import type { ParamListBase } from "expo-router/react-navigation";
import { createStore, Provider } from "jotai";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { act } from "react";

const router = StackRouter({});
let state: StackNavigationState<ParamListBase>;
let store: ReturnType<typeof createStore>;
let layout: string;
mock.module("expo-router", () => ({
  useRoute: () => state.routes[state.index],
}));
const { useKeptState } = await import("./use-kept-state");

let title: string;
let setTitle: Dispatch<SetStateAction<string>>;
function Page() {
  [title, setTitle] = useKeptState("title", "Saved");
  return null;
}

let root: { render: (tree: ReactNode) => void; unmount: () => void };
/** Draws the top page, as a page of its own in each layout. */
function draw() {
  const { key, params } = state.routes[state.index];
  return act(() =>
    root.render(
      <Provider store={store}>
        <Page key={JSON.stringify([layout, key, params])} />
      </Provider>
    )
  );
}

function go(action: Parameters<typeof router.getStateForAction>[1]) {
  const result = router.getStateForAction(state, action, {
    routeGetIdList: {},
    routeNames: state.routeNames,
  });
  if (!isActionHandled(result)) {
    throw new Error(`Unhandled ${action.type}`);
  }
  state = result.state;
}
const task = (id: string) => ({ name: "task/[id]", params: { id } });

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
  root = require("react-dom/client").createRoot({
    nodeType: 9,
    addEventListener: mock(),
  });
  store = createStore();
  layout = "workspace";
  state = {
    index: 0,
    key: "navigator:root",
    routeKeySeq: 1,
    routeNames: ["(tabs)", "task/[id]"],
    routes: [{ key: "(tabs):0", name: "(tabs)" }],
    stale: false,
    type: "stack",
  };
  go({ type: "PUSH", payload: task("1") });
  await draw();
  await act(() => setTitle((current) => `${current} and typed`));
});
afterEach(async () => {
  await act(() => root.unmount());
  Reflect.deleteProperty(globalThis, "window");
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

test("a page keeps what was typed each time the window changes shape", async () => {
  layout = "phone";
  await draw();
  expect(title).toBe("Saved and typed");
  layout = "workspace";
  await draw();
  expect(title).toBe("Saved and typed");
});

test("a page closed as the window changes shape opens empty again", async () => {
  layout = "phone";
  go({ type: "GO_BACK" });
  await draw();
  go({ type: "PUSH", payload: task("1") });
  await draw();
  expect(title).toBe("Saved");
});

test("another task in the page's place starts from its own", async () => {
  // A link reuses the open page's route, key and all.
  const { key } = state.routes[state.index];
  go({ type: "NAVIGATE", payload: task("2") });
  expect(state.routes[state.index].key).toBe(key);
  await draw();
  expect(title).toBe("Saved");
});

test("the next person signed in starts from their own", async () => {
  store = createStore();
  layout = "phone";
  await draw();
  expect(title).toBe("Saved");
});
