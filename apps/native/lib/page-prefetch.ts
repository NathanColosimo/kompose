import type { Href } from "expo-router";
import { router, useNavigationContainerRef } from "expo-router";
import React from "react";

/**
 * A press that opens a page calls `prefetchPage` as the finger comes down,
 * and `endPagePress` on press-out whether or not it pushed anything.
 */

type Container = ReturnType<typeof useNavigationContainerRef>;
type State = NonNullable<ReturnType<Container["getRootState"]>>;

let container: Container | null = null;
let isPressing = false;
let ended: ReturnType<typeof setTimeout> | undefined;

/**
 * The push goes through the router's queue, which takes a frame or two;
 * past this a page that wasn't pushed is taken down.
 */
const PUSH_WAIT_MS = 250;

export function prefetchPage(href: Href) {
  clearTimeout(ended);
  isPressing = true;
  router.prefetch(href);
}

export function endPagePress() {
  isPressing = false;
  clearTimeout(ended);
  ended = setTimeout(dropUnpushed, PUSH_WAIT_MS);
}

function stacksOf(state: State | undefined): State[] {
  if (!state) {
    return [];
  }
  const inner = state.routes.flatMap((route) =>
    stacksOf(route.state as State | undefined)
  );
  return state.type === "stack" ? [state, ...inner] : inner;
}

/**
 * A stack's built pages are the routes after its focused one. One that
 * shares its name with a page open stays, the focused one included (an
 * event in the inspector while another is pressed): removing by name would
 * close that page too.
 */
function dropUnpushed() {
  if (isPressing || !container?.isReady()) {
    return;
  }
  for (const stack of stacksOf(container.getRootState())) {
    const stays = new Set(
      stack.routes.slice(0, stack.index + 1).map((route) => route.name)
    );
    const built = stack.routes
      .slice(stack.index + 1)
      .map((route) => route.name)
      .filter((name) => !stays.has(name));
    if (built.length > 0) {
      container.dispatch({
        payload: { routeNames: built },
        target: stack.key,
        type: "REMOVE_ROUTES",
      });
    }
  }
}

/** Gives `endPagePress` the navigation to take pages down from. */
export function usePagePrefetch() {
  const navigation = useNavigationContainerRef();
  React.useEffect(() => {
    container = navigation;
  }, [navigation]);
}
