import { createRouter } from "@tanstack/react-router";
import { NotFound } from "@/components/not-found";
import { PageError } from "@/components/page-error";
import { parseSearch, stringifySearch } from "@/lib/search-params";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    defaultErrorComponent: PageError,
    defaultNotFoundComponent: NotFound,
    // The default keeps a page's fallback up for at least 500 ms.
    defaultPendingMinMs: 0,
    defaultPreload: "intent",
    parseSearch,
    routeTree,
    scrollRestoration: true,
    stringifySearch,
  });
}
