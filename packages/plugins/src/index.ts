import { z } from "zod";

/**
 * Every plugin's ID, declared once. Use `PluginId` wherever code names a
 * plugin, and `pluginIdSchema` to check a string that comes from outside.
 * `connection.plugin_id` in the database is typed from this list.
 */
export const pluginIds = ["google-calendar", "whoop", "apple-health"] as const;
export const pluginIdSchema = z.enum(pluginIds);
export type PluginId = z.infer<typeof pluginIdSchema>;

/**
 * The plugins the user's phone feeds, which have no account to link. See
 * "Plugins the phone feeds" in documents/plugins.md.
 */
export const devicePluginIds = [
  "apple-health",
] as const satisfies readonly PluginId[];
export const devicePluginIdSchema = z.enum(devicePluginIds);
type DevicePluginId = z.infer<typeof devicePluginIdSchema>;

/**
 * Every Better Auth provider whose accounts link a plugin, declared once.
 * `webhook_subscription.provider` in the database is typed from this list.
 */
export const pluginProviders = ["google", "whoop"] as const;
export const pluginProviderSchema = z.enum(pluginProviders);
export type PluginProvider = z.infer<typeof pluginProviderSchema>;

interface PluginBase {
  /**
   * It writes day metrics and activities, which the calendar reads with
   * `days.list`. See "Data tables" in documents/plugins.md.
   */
  dayData: boolean;
  /** One sentence for Settings. */
  description: string;
  name: string;
}

/** The user links an account of a Better Auth provider. */
export interface OAuthPlugin extends PluginBase {
  /**
   * The provider's accounts also sign in to Kompose (Google), or only link
   * this plugin (WHOOP). See documents/plugins.md.
   */
  canSignIn: boolean;
  /** Stored in `connection.plugin_id`, and the last part of the webhook URL. */
  id: Exclude<PluginId, DevicePluginId>;
  link: "oauth";
  /** One user may link several accounts, or only one (WHOOP). */
  multipleAccounts: boolean;
  provider: PluginProvider;
}

/**
 * The user's phone reads the data and sends it to Kompose: there is no
 * account, and one connection per user. See "Plugins the phone feeds" in
 * documents/plugins.md.
 */
interface DevicePlugin extends PluginBase {
  /** Stored in `connection.plugin_id`. */
  id: DevicePluginId;
  link: "device";
}

/** An outside service a user connects. See documents/plugins.md. */
export type Plugin = OAuthPlugin | DevicePlugin;

/** Every plugin, in the order Settings lists them. */
export const plugins: readonly Plugin[] = [
  {
    canSignIn: true,
    dayData: false,
    description: "Events from these accounts show on your calendar.",
    id: "google-calendar",
    link: "oauth",
    multipleAccounts: true,
    name: "Google Calendar",
    provider: "google",
  },
  {
    canSignIn: false,
    dayData: true,
    description:
      "Sleep, recovery, and workouts from one WHOOP account show on your calendar.",
    id: "whoop",
    link: "oauth",
    multipleAccounts: false,
    name: "WHOOP",
    provider: "whoop",
  },
  {
    dayData: true,
    description:
      "Nutrition that apps log in Apple Health shows on your calendar.",
    id: "apple-health",
    link: "device",
    name: "Apple Health",
  },
];

/** A plugin's name, as Settings shows it. */
export function pluginName(id: PluginId): string {
  return plugins.find((plugin) => plugin.id === id)?.name ?? id;
}

/** The plugin an account from this Better Auth provider links. */
export function getPluginForProvider(
  providerId: string
): OAuthPlugin | undefined {
  return plugins.find(
    (plugin): plugin is OAuthPlugin =>
      plugin.link === "oauth" && plugin.provider === providerId
  );
}
