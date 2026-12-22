import type { AppRouterClient } from "@kompose/api/routers/index";
import { rpcSerializer } from "@kompose/api/rpc-serializer";
import { isUnauthorized } from "@kompose/state/errors";
import { keepUnchanged } from "@kompose/state/keep-unchanged";
import { withTimeLimit } from "@kompose/state/time-limit";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { RetryAfterLinkPlugin } from "@orpc/client/plugins";
import { QueryCache, QueryClient } from "@tanstack/react-query";
import { requireOptionalNativeModule } from "expo";
import type { FetchRequestInit as ExpoFetchInit } from "expo/fetch";
import { fetch as expoFetch } from "expo/fetch";
import { uuidv7 } from "uuidv7";
import { authClient } from "@/lib/auth-client";
import { env } from "@/lib/env";

/** Correlate server traces without a native OTel SDK; see documents/otel.md. */
function generateTraceparent(): string {
  const traceId = uuidv7().replace(/-/gu, "");
  const parentId = uuidv7().replace(/-/gu, "").slice(0, 16);
  return `00-${traceId}-${parentId}-01`;
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnMount: true,
        refetchOnWindowFocus: true,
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
        // The session ended on the server while the app still shows it, so
        // check it now instead of on the next return to the foreground. Each
        // open query fails this way, and refetch cancels a check in flight to
        // start another, so only the first failure starts one.
        const session = authClient.$store.atoms.session.get();
        if (session.data && !session.isRefetching) {
          session.refetch();
        }
      },
    }),
  });
}

const link = new RPCLink({
  // React Native's built-in fetch does not support SSE / ReadableStream.
  // expo/fetch provides streaming support required for oRPC eventIterator.
  fetch: withTimeLimit(async (url, init) => {
    const response = await expoFetch(url, {
      ...(init as ExpoFetchInit),
      // headers() attaches the Better Auth cookie. Native cookie handling on
      // iOS can interfere with that header and break session resolution.
      credentials: "omit",
    });
    return response as unknown as Response;
  }),
  async headers() {
    const headers = new Map<string, string>();
    const cookies = await authClient.getCookie();
    if (cookies) {
      headers.set("Cookie", cookies);
    }
    headers.set("traceparent", generateTraceparent());
    // Client timestamp for network latency measurement on the server
    headers.set("x-request-start", Date.now().toString());
    return Object.fromEntries(headers);
  },
  origin: env.EXPO_PUBLIC_SERVER_URL,
  plugins: [new RetryAfterLinkPlugin({ maxAttempts: 2 })],
  serializer: rpcSerializer,
  url: "/api/rpc",
});

export const orpc: AppRouterClient = createORPCClient(link);

/** Added to Expo's fetch by `patches/`, on iOS. */
const expoFetchModule = requireOptionalNativeModule<{
  renewConnections?: () => Promise<void>;
}>("ExpoFetchModule");

/**
 * Makes requests from now on use a new connection. iOS sends them all over
 * one HTTP/2 connection, for minutes after it has died in silence.
 */
export function renewConnections() {
  expoFetchModule?.renewConnections?.();
}
