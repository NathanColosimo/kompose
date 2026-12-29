import { realpathSync } from "node:fs";
import { ELECTRON_AUTH_SCHEME } from "@kompose/desktop";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

/**
 * These link to the newest desktop release, so Vercel remakes them every 15
 * minutes. One copy serves every query string.
 */
const rule = { isr: { allowQuery: [], expiration: 900 } };
const remadePages = { "/": rule, "/download": rule };

/** `bun run dev` serves the app here, through portless. */
const devHosts = ["local.kompose.dev"];

export default defineConfig({
  plugins: [
    fumadocsMdx(),
    tailwindcss(),
    tanstackStart({
      // Every other page is a file made at build time.
      prerender: {
        enabled: true,
        filter: ({ path }) => !(path in remadePages),
      },
    }),
    nitro({
      devServer: {
        accessControl: {
          trustedHosts: devHosts,
          // The desktop app finishes its sign-in with this origin.
          trustedOrigins: [`${ELECTRON_AUTH_SCHEME}:/`],
        },
      },
      routeRules: remadePages,
      serverDir: "server",
      // On Vercel an address with no file, endpoint or rule gets public/404.html
      // and never runs the function, so what else needs it is listed here.
      ssrRoutes: ["/_serverFn/**"],
      vercel: { staticNotFound: true },
    }),
    react({ compiler: true }),
  ],
  resolve: { tsconfigPaths: true },
  server: {
    allowedHosts: devHosts,
    fs: {
      // Bun's global store keeps packages outside the repo, and the browser
      // asks for this one's font files.
      allow: [
        "../..",
        realpathSync(
          `${import.meta.dirname}/node_modules/@fontsource-variable/geist`
        ),
      ],
    },
  },
});
