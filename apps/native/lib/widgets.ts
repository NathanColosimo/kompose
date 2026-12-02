import { ExtensionStorage } from "@bacons/apple-targets";
import type { VisibleCalendars } from "@kompose/state/atoms/visible-calendars";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { authClient } from "@/lib/auth-client";
import { env } from "@/lib/env";

/**
 * Where the widgets read the session. `KomposeSession.swift` reads the same
 * Keychain item, so the two must agree; see documents/widgets.md.
 */
const SESSION_KEY = "session";
const SESSION_OPTIONS: SecureStore.SecureStoreOptions = {
  // The App Group doubles as a Keychain group the widget extension can read.
  accessGroup: "group.com.nathancolosimo.kompose",
  // A widget reloads while the phone is locked. The item stays on this
  // phone: the app writes it again after a restore to a new one.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  keychainService: "kompose-widgets",
};

/**
 * Hands the widgets what they need to fetch their own data (the server, the
 * session cookie and the calendars the app shows), then redraws them. Signed
 * out, it takes the session away.
 */
export async function syncWidgets(calendars: VisibleCalendars) {
  if (Platform.OS !== "ios") {
    return;
  }
  const cookie = await authClient.getCookie();
  if (cookie) {
    await SecureStore.setItemAsync(
      SESSION_KEY,
      JSON.stringify({
        calendars,
        cookie,
        serverUrl: env.EXPO_PUBLIC_SERVER_URL,
      }),
      SESSION_OPTIONS
    );
  } else {
    await SecureStore.deleteItemAsync(SESSION_KEY, SESSION_OPTIONS);
  }
  ExtensionStorage.reloadWidget();
}
