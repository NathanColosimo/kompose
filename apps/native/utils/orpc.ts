import { CLIENT_ID_HEADER } from "@kompose/api/realtime/client-id";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { createRpcSerializer } from "@kompose/api/rpc-serializer";
import { CLIENT_ID, withTimeLimit } from "@kompose/state/connection";
import { isUnauthorized, recheckSession } from "@kompose/state/errors";
import { keepUnchanged } from "@kompose/state/keep-unchanged";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { RetryAfterLinkPlugin } from "@orpc/client/plugins";
import { notifyManager, QueryCache, QueryClient } from "@tanstack/react-query";
import type { FetchRequestInit as ExpoFetchInit } from "expo/fetch";
import { fetch as expoFetch } from "expo/fetch";
import { authClient } from "@/lib/auth-client";
import { env } from "@/lib/env";

// The default timer can draw a closed form a frame before its optimistic
// rows appear. Notify subscribers before the next paint, as on the web.
notifyManager.setScheduler(queueMicrotask);

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) =>
          !isUnauthorized(error) && failureCount < 1,
        staleTime: 1000 * 60,
        structuralSharing: keepUnchanged,
      },
    },
    queryCache: new QueryCache({
      onError: (error) => {
        console.log(error);
        if (!isUnauthorized(error)) {
          return;
        }
        recheckSession(authClient.$store.atoms.session?.get());
      },
    }),
  });
}

const link = new RPCLink({
  // React Native's built-in fetch does not support SSE / ReadableStream.
  // expo/fetch provides streaming support required for oRPC eventIterator.
  async fetch(url, init, _options, path) {
    const response = await expoFetch(url, {
      ...(init as ExpoFetchInit),
      // headers() attaches the Better Auth cookie. Native cookie handling on
      // iOS can interfere with that header and break session resolution.
      credentials: "omit",
      signal: withTimeLimit(init.signal, path) ?? undefined,
    });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Expo's own Response type, with what oRPC reads from one
    return response as unknown as Response;
  },
  async headers() {
    const headers = new Map([[CLIENT_ID_HEADER, CLIENT_ID]]);
    const cookies = await authClient.getCookie();
    if (cookies) {
      headers.set("Cookie", cookies);
    }
    // Client timestamp for network latency measurement on the server
    headers.set("x-request-start", Date.now().toString());
    return Object.fromEntries(headers);
  },
  origin: env.EXPO_PUBLIC_SERVER_URL,
  plugins: [new RetryAfterLinkPlugin({ maxAttempts: 2 })],
  serializer: createRpcSerializer({ reuse: true }),
  url: "/api/rpc",
});

export const orpc: AppRouterClient = createORPCClient(link);
