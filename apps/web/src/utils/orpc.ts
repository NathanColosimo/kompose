import { CLIENT_ID_HEADER } from "@kompose/api/realtime/client-id";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { rpcSerializer } from "@kompose/api/rpc-serializer";
import { CLIENT_ID, withTimeLimit } from "@kompose/state/connection";
import {
  errorMessage,
  isUnauthorized,
  recheckSession,
} from "@kompose/state/errors";
import { lastChangeAtom } from "@kompose/state/hooks/use-tasks";
import { keepUnchanged } from "@kompose/state/keep-unchanged";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { RetryAfterLinkPlugin } from "@orpc/client/plugins";
import {
  MutationCache,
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
    mutationCache: new MutationCache({
      onSuccess: (_data, saved) => {
        const isHeld = saved instanceof Object && "failureMessage" in saved;
        if (!(isHeld && saved.failureMessage)) {
          return;
        }
        // From a try before this one: "It's still in the editor".
        for (const notice of toast.getToasts()) {
          if ("title" in notice && notice.title === saved.failureMessage) {
            toast.dismiss(notice.id);
          }
        }
      },
    }),
    queryCache: new QueryCache({
      onError: (error) => {
        if (isUnauthorized(error)) {
          recheckSession(authClient.$store.atoms.session?.get());
          return;
        }
        if (suppressToasts) {
          return;
        }

        const message = errorMessage(error);
        toast.error(message, {
          action: {
            label: "retry",
            onClick: () => {
              // Only what failed, to avoid cascading refetches.
              void queryClient.invalidateQueries({
                predicate: ({ state }) => state.status === "error",
              });
            },
          },
          // Every calendar is its own query, and they fail together.
          id: message,
        });
      },
    }),
  });

  // Any write is the last thing done now. One that Ctrl+Z can take back says
  // so itself as it starts.
  queryClient.getMutationCache().subscribe(({ type }) => {
    if (type === "added") {
      getDefaultStore().set(lastChangeAtom, null);
    }
  });

  return queryClient;
}

const link = new RPCLink({
  fetch(url, init, _options, path) {
    return globalThis.fetch(url, {
      ...init,
      credentials: "include",
      // Sent as the page goes away, which cancels other requests.
      keepalive: url.endsWith("/sync/close"),
      signal: withTimeLimit(init.signal, path),
    });
  },
  headers: () => ({
    [CLIENT_ID_HEADER]: CLIENT_ID,
    "x-request-start": Date.now().toString(),
  }),
  plugins: [new RetryAfterLinkPlugin({ maxAttempts: 2 })],
  serializer: rpcSerializer,
  url: "/api/rpc",
});

export const orpc: AppRouterClient = createORPCClient(link);
