import { env } from "@kompose/env";
import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import type { ErrorInfo } from "react";
import { NotFound } from "@/components/not-found";
import { PageError } from "@/components/page-error";
import { parseSearch, stringifySearch } from "@/lib/search-params";
import { routeTree } from "./routeTree.gen";

/** A page made at build time has no request to read the address from. */
const getOrigin = createIsomorphicFn().server(() => env.WEB_URL);

/** The server refuses a report from a signed-out window. */
function reportCrash(crash: unknown, { componentStack }: ErrorInfo) {
  // Loaded only now: public pages don't download the API client.
  import("@/utils/orpc")
    .then(({ orpc }) =>
      orpc.crashes.report({
        componentStack,
        error: String(crash),
        path: window.location.pathname,
        stack: crash instanceof Error ? crash.stack : undefined,
      })
    )
    .catch(() => undefined);
}

export function getRouter() {
  return createRouter({
    defaultErrorComponent: PageError,
    defaultNotFoundComponent: NotFound,
    defaultOnCatch: reportCrash,
    // The default keeps a page's fallback up for at least 500 ms.
    defaultPendingMinMs: 0,
    defaultPreload: "intent",
    origin: getOrigin(),
    parseSearch,
    routeTree,
    // The calendar keeps its own place. Restoring it here would undo the scroll
    // that brings an opened task into view.
    scrollRestoration: ({ location }) => location.pathname !== "/dashboard",
    stringifySearch,
  });
}
