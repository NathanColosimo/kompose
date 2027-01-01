import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { z } from "zod";

const googleLinkSchema = z.object({ provider: z.literal("google") });

/**
 * Linking or reconnecting a Google account always shows Google's account
 * chooser and consent screen. The chooser lets the user link an account other
 * than the one they signed in with. Google sends a new refresh token only with
 * consent, which is what Reconnect needs.
 *
 * A server hook, so app versions that are already installed link this way too.
 */
export function googleLinkConsent(): BetterAuthPlugin {
  return {
    hooks: {
      before: [
        {
          handler: createAuthMiddleware(() =>
            Promise.resolve({
              context: {
                body: {
                  additionalParams: { prompt: "select_account consent" },
                },
              },
            })
          ),
          matcher: (ctx) =>
            ctx.path === "/link-social" &&
            googleLinkSchema.safeParse(ctx.body).success,
        },
      ],
    },
    id: "google-link-consent",
  };
}
