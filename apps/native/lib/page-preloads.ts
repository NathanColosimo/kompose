import type { Stack } from "expo-router";
import type { ComponentProps } from "react";

export const dropUnpushed = { type: "DROP_UNPUSHED" };

/**
 * All pages built on press-in belong to the root stack. Use its live state
 * because resetting a snapshot can undo a tab switch in the same React batch.
 */
export const pagePrefetchRouter = ((original) => ({
  getStateForAction(state, action, config) {
    if (action.type !== dropUnpushed.type) {
      return original.getStateForAction(state, action, config);
    }

    // Keep preloads that share an open name, e.g. a second inspector event.
    const open = new Set(
      state.routes.slice(0, state.index + 1).map((route) => route.name)
    );
    const routes = state.routes.filter((route) => open.has(route.name));
    return {
      affectedRouteKey: state.routes[state.index]?.key,
      state:
        routes.length === state.routes.length ? state : { ...state, routes },
    };
  },
})) satisfies NonNullable<ComponentProps<typeof Stack>["UNSTABLE_router"]>;
