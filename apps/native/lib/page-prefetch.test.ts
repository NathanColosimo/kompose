import { expect, test } from "bun:test";
import type { NavigationAction, StackNavigationState } from "expo-router";
// Load the reducers without the React Native views in expo-router's entry point.
import { StackRouter } from "expo-router/build/react-navigation/routers/StackRouter";
import { TabRouter } from "expo-router/build/react-navigation/routers/TabRouter";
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
  expect(built.routes.at(-1)?.key).toBe(pushed.routes[pushed.index].key);
  expect(reduce(pushed, dropUnpushed)).toBe(pushed);
});

test("cleanup preserves focus and history after a tab switch", () => {
  const root = { ...stack, index: 0, routes: [stack.routes[0]] };
  const built = reduce(root, { type: "PRELOAD", payload: task });
  const nested = reduce(
    { ...stack, key: "nested" },
    { type: "PRELOAD", payload: task }
  );
  const tabs = TabRouter({ backBehavior: "history" });
  const routeNames = ["tasks", "calendar"];
  const switched = tabs.getStateForAction(
    {
      index: 0,
      key: "tabs",
      routeKeySeq: 2,
      routeNames,
      routes: [
        { key: "tasks", name: "tasks", state: nested },
        { key: "calendar", name: "calendar" },
      ],
      stale: false,
      type: "tab",
    },
    { type: "JUMP_TO", payload: { name: "calendar" } },
    { routeGetIdList: {}, routeNames }
  );
  if (!isActionHandled(switched)) {
    throw new Error("Could not switch tabs");
  }
  const route = { key: "tabs", name: "(tabs)", state: switched.state };
  const current = { ...built, routes: [route, ...built.routes.slice(1)] };
  const cleaned = reduce(current, dropUnpushed);
  expect(cleaned.routes).toHaveLength(1);
  const state = cleaned.routes[0].state;
  expect(state?.index).toBe(1);
  expect(state?.history).toEqual(switched.state.history);
  expect(state?.routes[0].state?.routes).toEqual(stack.routes);
});
