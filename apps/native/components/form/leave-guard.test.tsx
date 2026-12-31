import { expect, mock, test } from "bun:test";
import type { StackNavigationState } from "expo-router";
import {
  StackActions,
  StackRouter,
} from "expo-router/build/react-navigation/routers/StackRouter";
import { isActionHandled } from "expo-router/build/react-navigation/routers/utils";
import type { ParamListBase } from "expo-router/react-navigation";

type Action = Parameters<typeof router.getStateForAction>[1];
const router = StackRouter({});
const task = (key: string) => ({
  key,
  name: "task/[id]",
  params: { id: key },
});
const parent = task("parent");
// A phone's layout lays a subtask over its parent task, and so does the
// inspector once the window is made wide.
let state: StackNavigationState<ParamListBase> = {
  index: 2,
  key: "root",
  routeKeySeq: 3,
  routeNames: ["(tabs)", "task/[id]"],
  routes: [{ key: "(tabs)", name: "(tabs)" }, parent, task("subtask")],
  stale: false,
  type: "stack",
};
let ask: (event: { repeat: () => void }) => void;
const alert = mock(() => state.routes.map(({ key }) => key));

mock.module("react-native", () => ({
  Alert: { alert },
  Platform: { OS: "ios" },
}));
mock.module("@/lib/layout", () => ({ useIsInInspector: () => true }));
mock.module("expo-router/react-navigation", () => ({ StackActions }));
mock.module("expo-router", () => ({
  useNavigation: () => ({
    // As the router: an action says which page it came from.
    dispatch: (action: Action) => {
      const fromPage = { source: parent.key, ...action };
      const result = router.getStateForAction(state, fromPage, {
        routeGetIdList: {},
        routeNames: state.routeNames,
      });
      if (isActionHandled(result)) {
        state = { ...state, ...result.state } as typeof state;
      }
    },
    getState: () => state,
    isFocused: () => state.routes[state.index] === parent,
  }),
  usePreventRemove: (isOn: boolean, callback: typeof ask) => {
    expect(isOn).toBe(true);
    ask = callback;
  },
  useRoute: () => parent,
  useRouter: () => ({}),
}));
const { useLeaveGuard } = await import("./leave-guard");

function Page() {
  useLeaveGuard(true);
  return null;
}

test("a changed page under another is in view as it asks", () => {
  require("react-dom/server").renderToStaticMarkup(<Page />);
  ask({ repeat: () => undefined });
  expect(alert.mock.results.map(({ value }) => value)).toEqual([
    ["(tabs)", "parent"],
  ]);
  expect(state.routes[state.index]).toBe(parent);
});
