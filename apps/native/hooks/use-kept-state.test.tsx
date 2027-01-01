import { beforeEach, expect, mock, test } from "bun:test";
import type { StackNavigationState } from "expo-router";
// Load the reducers without the React Native views in expo-router's entry point.
import { StackRouter } from "expo-router/build/react-navigation/routers/StackRouter";
import { isActionHandled } from "expo-router/build/react-navigation/routers/utils";
import type { ParamListBase } from "expo-router/react-navigation";
import { createStore, Provider } from "jotai";
import type { Dispatch, SetStateAction } from "react";
import { act } from "react";
import { createTestRoot } from "@/test/render";

const router = StackRouter({});
let state: StackNavigationState<ParamListBase>;
let store: ReturnType<typeof createStore>;
let layout: string;
function openPage() {
  const page = state.routes[state.index];
  if (!page) {
    throw new Error("No page is open");
  }
  return page;
}
mock.module("expo-router", () => ({ useRoute: openPage }));
const { useKeptState } = await import("./use-kept-state");

let title: string;
let setTitle: Dispatch<SetStateAction<string>>;
function Page() {
  const { params } = openPage();
  const given = params && "title" in params ? String(params.title) : "Saved";
  [title, setTitle] = useKeptState("title", given);
  return null;
}

let root: ReturnType<typeof createTestRoot>;
/** Draws the top page, as a page of its own in each layout. */
function draw() {
  const { key, name, params } = openPage();
  return act(() =>
    root.render(
      <Provider store={store}>
        <Page
          // The new-task page starts again when its params change.
          key={JSON.stringify([layout, key, name === "task/new" && params])}
        />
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
  root = createTestRoot();
  store = createStore();
  layout = "workspace";
  state = {
    index: 0,
    key: "navigator:root",
    routeKeySeq: 1,
    routeNames: ["(tabs)", "task/[id]", "task/new"],
    routes: [{ key: "(tabs):0", name: "(tabs)" }],
    stale: false,
    type: "stack",
  };
  go({ type: "PUSH", payload: task("1") });
  await draw();
  await act(() => setTitle((current) => `${current} and typed`));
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

test("a page built ahead starts from the params it is pushed with", async () => {
  go({ type: "PRELOAD", payload: { name: "task/new" } });
  const ahead = state.routes[state.index + 1];
  const open = state;
  state = { ...state, index: state.index + 1 };
  await draw();
  state = open;
  go({
    type: "PUSH",
    payload: { name: "task/new", params: { title: "From the card" } },
  });
  expect(ahead?.key).toBe(openPage().key);
  await draw();
  expect(title).toBe("From the card");
});

test("the next person signed in starts from their own", async () => {
  store = createStore();
  layout = "phone";
  await draw();
  expect(title).toBe("Saved");
});
