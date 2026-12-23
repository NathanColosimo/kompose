import type { AppRouterClient } from "@kompose/api/routers/index";
import { rpcSerializer } from "@kompose/api/rpc-serializer";
import { clientEnv } from "@kompose/env/client";
import { lostConnectionAtom } from "@kompose/state/atoms/connection";
import { TASKS_QUERY_KEY } from "@kompose/state/atoms/tasks";
import { errorMessage, isUnauthorized } from "@kompose/state/errors";
import { retryFailedQueries } from "@kompose/state/failed-queries";
import { GOOGLE_EVENTS_QUERY_KEY } from "@kompose/state/google-calendar-query-keys";
import { keepUnchanged } from "@kompose/state/keep-unchanged";
import { withTimeLimit } from "@kompose/state/time-limit";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { RetryAfterLinkPlugin } from "@orpc/client/plugins";
import {
  matchQuery,
  notifyManager,
  QueryCache,
  QueryClient,
} from "@tanstack/react-query";
import { getDefaultStore } from "jotai";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";

// TanStack tells components about a cache write in a setTimeout by default,
// so a frame could paint between an input's own state change and the
// optimistic write it made: a dropped calendar block showed at its old place
// for a frame. In a microtask, both render before the next paint.
notifyManager.setScheduler(queueMicrotask);

interface CreateAppQueryClientOptions {
  suppressToasts: boolean;
}

export function createAppQueryClient({
  suppressToasts,
}: CreateAppQueryClientOptions) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // The dashboard's queries start before its session check returns, so
        // a signed-out visitor gets a 401; the layout redirects to /login.
        retry: (failureCount, error) =>
          !isUnauthorized(error) && failureCount < 3,
        structuralSharing: keepUnchanged,
      },
    },
    queryCache: new QueryCache({
      onError: (error, query) => {
        const session = authClient.$store.atoms.session.get();
        if (isUnauthorized(error)) {
          // Refetch cancels the current check, so a burst of 401s must share one.
          if (session.data && !session.isRefetching) {
            session.refetch();
          }
          return;
        }
        // The header says when the server is out of reach, and the page when
        // there's no session. The list and the calendar say what they miss.
        // A month that was only passed by isn't missed at all.
        const needsNoNotice =
          !query.isActive() ||
          getDefaultStore().get(lostConnectionAtom) !== null ||
          !session.data ||
          (query.state.data === undefined &&
            [TASKS_QUERY_KEY, GOOGLE_EVENTS_QUERY_KEY].some((queryKey) =>
              matchQuery({ queryKey }, query)
            ));
        if (suppressToasts || needsNoNotice) {
          return;
        }
        const message = errorMessage(error);
        toast.error(message, {
          action: {
            label: "Try again",
            onClick: () => retryFailedQueries(queryClient),
          },
          // Several that fail the same way say it once.
          id: message,
        });
      },
    }),
  });

  return queryClient;
}

const link = new RPCLink({
  fetch: withTimeLimit((url, init) =>
    globalThis.fetch(url, { ...init, credentials: "include" })
  ),
  headers: async () => {
    if (typeof window !== "undefined") {
      const h: Record<string, string> = {
        "x-request-start": Date.now().toString(),
      };
      return h;
    }

    const { headers } = await import("next/headers");
    return Object.fromEntries(await headers());
  },
  origin: clientEnv.NEXT_PUBLIC_WEB_URL,
  plugins: [new RetryAfterLinkPlugin({ maxAttempts: 2 })],
  serializer: rpcSerializer,
  url: "/api/rpc",
});

export const orpc: AppRouterClient = createORPCClient(link);
