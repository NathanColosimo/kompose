import { afterEach, expect, mock, test } from "bun:test";
import type { StackNavigationState } from "expo-router";
import {
  StackActions,
  StackRouter,
} from "expo-router/build/react-navigation/routers/StackRouter";
import { isActionHandled } from "expo-router/build/react-navigation/routers/utils";
import type { ParamListBase } from "expo-router/react-navigation";
import { act, createContext, use } from "react";

type Action = Parameters<typeof router.getStateForAction>[1];
type Ask = (event: { repeat: () => void }) => void;
const router = StackRouter({});
const Route = createContext("");
let state: StackNavigationState<ParamListBase>;
/** What each changed page does when it would be closed. */
const guards = new Map<string, Ask>();
/** The question on screen: its buttons by name. */
let question: Record<string, () => void> | null = null;

/** As expo-router: a page with a guard stays, and is asked. */
function dispatch(action: Action) {
  const result = router.getStateForAction(state, action, {
    routeGetIdList: {},
    routeNames: state.routeNames,
  });
  if (!isActionHandled(result)) {
    throw new Error(`Unhandled ${action.type}`);
  }
  const { routes } = result.state;
  const stopped = state.routes.filter(
    ({ key }) => guards.has(key) && !routes.some((route) => route.key === key)
  );
  if (stopped.length === 0) {
    state = { ...state, ...result.state } as typeof state;
  }
  for (const { key } of stopped.toReversed()) {
    guards.get(key)?.({
      repeat: () => {
        guards.delete(key);
        dispatch(action);
      },
    });
  }
}

mock.module("react-native", () => ({
  Alert: {
    alert: (
      _title: string,
      _message: undefined,
      buttons: { onPress: () => void; text: string }[]
    ) => {
      question = Object.fromEntries(
        buttons.map(({ onPress, text }) => [text, onPress])
      );
    },
  },
}));
mock.module("@/lib/layout", () => ({ useIsInInspector: () => true }));
mock.module("expo-router/react-navigation", () => ({ StackActions }));
mock.module("expo-router", () => ({
  useFocusEffect: () => undefined,
  useNavigation: () => {
    const key = use(Route);
    return {
      dispatch,
      isFocused: () => state.routes[state.index].key === key,
    };
  },
  usePreventRemove: (_isOn: boolean, ask: Ask) => guards.set(use(Route), ask),
  useRoute: () => ({ key: use(Route), name: use(Route) }),
  useRouter: () => ({}),
}));
const { useLeaveGuard } = await import("./leave-guard");

function ChangedPage() {
  useLeaveGuard(true);
  return null;
}

/** Answers the question on screen. */
function answer(text: "Discard" | "Keep editing") {
  const press = question?.[text];
  question = null;
  return act(() => press?.());
}

let unmount: () => Promise<void>;
afterEach(() => unmount());

test("each changed page is asked about while it is the one in view", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(globalThis, "window", { HTMLIFrameElement: class {} });
  const root = require("react-dom/client").createRoot({
    nodeType: 9,
    addEventListener: mock(),
  });
  unmount = () => act(() => root.unmount());
  const names = ["(tabs)", "tag/[id]", "tag/[id]/tasks", "task/[id]"];
  state = {
    index: 3,
    key: "root",
    routeKeySeq: 4,
    routeNames: [...names, "event"],
    routes: names.map((name) => ({ key: name, name })),
    stale: false,
    type: "stack",
  };
  await act(() =>
    root.render(
      ["tag/[id]", "task/[id]"].map((key) => (
        <Route key={key} value={key}>
          <ChangedPage />
        </Route>
      ))
    )
  );
  const inView = () => state.routes[state.index].name;

  await act(() => dispatch(StackActions.popToTop()));
  expect([question !== null, inView()]).toEqual([true, "task/[id]"]);
  await answer("Discard");
  expect([question !== null, inView()]).toEqual([true, "tag/[id]"]);
  await answer("Keep editing");
  expect([question !== null, inView()]).toEqual([false, "tag/[id]"]);

  await act(() => dispatch(StackActions.popToTop()));
  await answer("Discard");
  expect([question !== null, inView()]).toEqual([false, "(tabs)"]);
});
