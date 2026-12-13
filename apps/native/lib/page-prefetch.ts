import type { Href } from "expo-router";
import { router, useNavigationContainerRef } from "expo-router";
import React from "react";
import { dropUnpushed } from "./page-preloads";

/**
 * A press that opens a page calls `prefetchPage` as the finger comes down,
 * and `endPagePress` on press-out whether or not it pushed anything.
 */

type Container = ReturnType<typeof useNavigationContainerRef>;

let container: Container | null = null;
let ended: ReturnType<typeof setTimeout> | undefined;

/**
 * The push goes through the router's queue, which takes a frame or two;
 * past this a page that wasn't pushed is taken down.
 */
const PUSH_WAIT_MS = 250;

export function prefetchPage(href: Href) {
  clearTimeout(ended);
  router.prefetch(href);
}

export function endPagePress() {
  clearTimeout(ended);
  ended = setTimeout(() => {
    if (container?.isReady()) {
      container.dispatch(dropUnpushed);
    }
  }, PUSH_WAIT_MS);
}

/** Gives `endPagePress` the navigation to take pages down from. */
export function usePagePrefetch() {
  const navigation = useNavigationContainerRef();
  React.useEffect(() => {
    container = navigation;
  }, [navigation]);
}
