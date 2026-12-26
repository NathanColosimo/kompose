import { expoClient } from "@better-auth/expo/client";
import { lastLoginMethodClient } from "@better-auth/expo/plugins";
import type { auth } from "@kompose/auth";
import { withTimeLimit } from "@kompose/state/time-limit";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { env } from "@/lib/env";

export const authClient = createAuthClient({
  baseURL: env.EXPO_PUBLIC_SERVER_URL,
  fetchOptions: { customFetchImpl: withTimeLimit(fetch) },
  plugins: [
    expoClient({
      cookiePrefix: Constants.expoConfig?.scheme as string,
      scheme: Constants.expoConfig?.scheme as string,
      storage: SecureStore,
      storagePrefix: Constants.expoConfig?.scheme as string,
    }),
    lastLoginMethodClient({
      storage: SecureStore,
      storagePrefix: Constants.expoConfig?.scheme as string,
    }),
    inferAdditionalFields<typeof auth>(),
  ],
});
