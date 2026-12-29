import { electronProxyClient } from "@better-auth/electron/proxy";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import type { auth } from "@kompose/auth";
import {
  ELECTRON_AUTH_CLIENT_ID,
  ELECTRON_AUTH_SCHEME,
} from "@kompose/desktop";
import { clientEnv } from "@kompose/env/client";
import {
  inferAdditionalFields,
  lastLoginMethodClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { isDesktopRuntime } from "./desktop";

export const authClient = createAuthClient({
  baseURL: clientEnv.NEXT_PUBLIC_WEB_URL,
  plugins: [
    inferAdditionalFields<typeof auth>(),
    lastLoginMethodClient({ cookieName: "kompose.last_used_login_method" }),
    // Sends the signed OAuth query from /login and /oauth/consent during MCP authorization.
    oauthProviderClient(),
    electronProxyClient({
      clientID: ELECTRON_AUTH_CLIENT_ID,
      cookiePrefix: "kompose",
      protocol: { scheme: ELECTRON_AUTH_SCHEME },
    }),
  ],
});

// The dashboard and the command bar wait for the session, so ask for it before
// React has drawn them.
if (typeof window !== "undefined") {
  authClient.$store.atoms.session.get();
}

/** Only forward Better Auth's Electron PKCE parameters from browser sign-in pages. */
export function getElectronAuthQuery() {
  if (typeof window === "undefined" || isDesktopRuntime()) {
    return null;
  }
  const query = new URLSearchParams(window.location.search);
  const client_id = query.get("client_id");
  const state = query.get("state");
  const code_challenge = query.get("code_challenge");
  return client_id === ELECTRON_AUTH_CLIENT_ID && state && code_challenge
    ? { client_id, code_challenge, state }
    : null;
}

export function extractAuthErrorMessage(result: unknown) {
  if (!result || typeof result !== "object" || !("error" in result)) {
    return null;
  }
  const error = result.error as {
    message?: string;
    statusText?: string;
  } | null;
  return error?.message || error?.statusText || null;
}
