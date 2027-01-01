import { expect, test } from "bun:test";
import type { NavigationAction, StackNavigationState } from "expo-router";
// Load the reducers without the React Native views in expo-router's entry point.
import { StackRouter } from "expo-router/build/react-navigation/routers/StackRouter";
import { isActionHandled } from "expo-router/build/react-navigation/routers/utils";
import type { ParamListBase } from "expo-router/react-navigation";
import { dropUnpushed, pagePrefetchRouter } from "./page-preloads";

const router = pagePrefetchRouter<NavigationAction>(StackRouter({}));
const task = { name: "task/[id]", params: { id: "3" } };
const stack: StackNavigationState<ParamListBase> = {
  index: 1,
  key: "root",
  routeKeySeq: 4,
  routeNames: ["(tabs)", "event", "task/[id]"],
  routes: [
    { key: "tabs", name: "(tabs)" },
    { key: "open", name: "event", params: { id: "1" } },
  ],
  stale: false,
  type: "stack",
};
const config = { routeGetIdList: {}, routeNames: stack.routeNames };

function reduce(state: typeof stack, action: NavigationAction) {
  const result = router.getStateForAction(state, action, config);
  if (!isActionHandled(result)) {
    throw new Error(`Unhandled ${action.type}`);
  }
  return result.state;
}

test("cancel keeps pages that share a name with the focus or back stack", () => {
  const current = reduce(stack, {
    type: "PRELOAD",
    payload: { name: "event", params: { id: "2" } },
  });
  const built = reduce(current, { type: "PRELOAD", payload: task });
  expect(reduce(built, dropUnpushed).routes).toEqual(current.routes);

  const pushed = reduce(built, { type: "PUSH", payload: task });
  expect(built.routes.at(-1)?.key).toBe(pushed.routes[pushed.index]?.key);
  expect(reduce(pushed, dropUnpushed)).toBe(pushed);
});

test("cancel removes only root preloads and leaves nested navigation alone", () => {
  const nested = reduce(
    { ...stack, key: "child" },
    { type: "PRELOAD", payload: task }
  );
  const tabs = { key: "tabs", name: "(tabs)", state: nested };
  const root = { ...stack, index: 0, routes: [tabs] };
  const built = reduce(root, { type: "PRELOAD", payload: task });
  const cleaned = reduce(built, dropUnpushed);
  expect(cleaned.routes).toHaveLength(1);
  expect(cleaned.routes[0]).toBe(tabs);
});
