import { z } from "zod";

/**
 * Every plugin's ID, declared once. Use `PluginId` wherever code names a
 * plugin, and `pluginIdSchema` to check a string that comes from outside.
 * `connection.plugin_id` in the database is typed from this list.
 */
export const pluginIds = [
  "google-calendar",
  "whoop",
  "cronometer",
  "apple-health",
] as const;
export const pluginIdSchema = z.enum(pluginIds);
export type PluginId = z.infer<typeof pluginIdSchema>;

/**
 * The plugins the user's phone feeds, which have no account to link. See
 * "Plugins the phone feeds" in documents/plugins.md.
 */
const devicePluginIds = ["apple-health"] as const satisfies readonly PluginId[];
export const devicePluginIdSchema = z.enum(devicePluginIds);
type DevicePluginId = z.infer<typeof devicePluginIdSchema>;

/**
 * The plugins the user connects with the service's own email and password.
 * See "Plugins that sign in with a password" in documents/plugins.md.
 */
type PasswordPluginId = Extract<PluginId, "cronometer">;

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
  id: Exclude<PluginId, DevicePluginId | PasswordPluginId>;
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

/**
 * The user types the service's email and password into Kompose, which signs
 * in as them: there is no Better Auth account, and one connection per user.
 * See "Plugins that sign in with a password" in documents/plugins.md.
 */
interface PasswordPlugin extends PluginBase {
  /** Stored in `connection.plugin_id`. */
  id: PasswordPluginId;
  link: "password";
}

/** An outside service a user connects. See documents/plugins.md. */
export type Plugin = OAuthPlugin | DevicePlugin | PasswordPlugin;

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
      "Calories, protein, carbs, and fat you log in Cronometer show on your calendar.",
    id: "cronometer",
    link: "password",
    name: "Cronometer",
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
