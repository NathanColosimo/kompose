import type { OAuthPlugin, PluginId } from "@kompose/plugins";
import { createURL } from "expo-linking";
import type { Atom } from "jotai";
import { atom } from "jotai";
import type { LucideIcon } from "lucide-react-native";
import { Activity, CalendarDays, Heart, Utensils } from "lucide-react-native";
import {
  appleHealthSyncProblemAtom,
  hasAppleHealth,
  requestAppleHealthAccess,
} from "@/lib/apple-health";
import { authClient } from "@/lib/auth-client";

/** A plugin the server syncs has nothing to report from this phone. */
const noSyncProblemAtom = atom<string | null>(null);

/** What Settings on the phone knows about each plugin. */
export const pluginSettings: Record<
  PluginId,
  {
    icon: LucideIcon;
    /**
     * Asks the phone for the data it feeds the plugin, before connecting it.
     * Null where an account is linked instead, and where this phone can't
     * feed the plugin (Apple Health on Android).
     */
    requestAccess: (() => Promise<void>) | null;
    /** Why this phone's last sync sent nothing; null when it sent data. */
    syncProblemAtom: Atom<string | null>;
  }
> = {
  "apple-health": {
    icon: Heart,
    requestAccess: hasAppleHealth ? requestAppleHealthAccess : null,
    syncProblemAtom: appleHealthSyncProblemAtom,
  },
  cronometer: {
    icon: Utensils,
    requestAccess: null,
    syncProblemAtom: noSyncProblemAtom,
  },
  "google-calendar": {
    icon: CalendarDays,
    requestAccess: null,
    syncProblemAtom: noSyncProblemAtom,
  },
  whoop: {
    icon: Activity,
    requestAccess: null,
    syncProblemAtom: noSyncProblemAtom,
  },
};

/** Starts the provider's sign-in; resolves after the in-app browser closes. */
export function linkAccount(plugin: OAuthPlugin) {
  return authClient.linkSocial({
    callbackURL: createURL("settings"),
    provider: plugin.provider,
  });
}
