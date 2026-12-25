import { randomUUID } from "node:crypto";
import type { AppRouterClient } from "@kompose/api/routers/index";
import { rpcSerializer } from "@kompose/api/rpc-serializer";
import { signIn } from "@kompose/sandbox/sign-in";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";

/**
 * A new account in this checkout's sandbox, signed in. Every test makes the
 * accounts it needs, so no two tests share data and they can run in any
 * order, at the same time, against a sandbox that has been used before.
 */
export async function account() {
  const email = `${randomUUID()}@kompose.test`;
  const { address, headers } = await signIn(email);
  const api: AppRouterClient = createORPCClient(
    new RPCLink({
      headers,
      origin: address,
      serializer: rpcSerializer,
      url: "/api/rpc",
    })
  );
  return {
    /** The app's API, as this account. */
    api,
    email,
    /** For a route outside the API: `fetch(path, init)` as this account. */
    fetch: (
      path: string,
      init?: RequestInit & { headers?: Record<string, string> }
    ) =>
      fetch(address + path, {
        ...init,
        headers: { ...headers, ...init?.headers },
      }),
  };
}
