import type { NavigationState, Stack } from "expo-router";
import type { ComponentProps } from "react";

export const dropUnpushed = { type: "DROP_UNPUSHED" };

/**
 * A reset built from getRootState() can undo a tab switch in the same
 * React batch. Filter the live tree when the root stack handles the action.
 */
export const pagePrefetchRouter = ((original) => ({
  getStateForAction(state, action, config) {
    if (action.type !== dropUnpushed.type) {
      return original.getStateForAction(state, action, config);
    }
    return {
      affectedRouteKey: state.routes[state.index]?.key,
      state: withoutUnpushed(state),
    };
  },
})) satisfies NonNullable<ComponentProps<typeof Stack>["UNSTABLE_router"]>;

function withoutUnpushed<State extends NavigationState>(state: State): State {
  let routes = state.routes;
  // Only stacks put preloads after the focus. Keep a second event while
  // the inspector shows one, and any other preload with an open name.
  if (state.type === "stack" && state.index < routes.length - 1) {
    const open = new Set(
      routes.slice(0, state.index + 1).map((route) => route.name)
    );
    routes = routes.filter((route) => open.has(route.name));
  }
  const next = routes.map((route) => {
    if (route.state?.stale !== false) {
      return route;
    }
    const child = withoutUnpushed(route.state);
    return child === route.state ? route : { ...route, state: child };
  });
  if (
    next.length === state.routes.length &&
    next.every((r, i) => r === state.routes[i])
  ) {
    return state;
  }
  return { ...state, routes: next };
}
