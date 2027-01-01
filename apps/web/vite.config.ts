import { realpathSync } from "node:fs";
import { ELECTRON_AUTH_SCHEME } from "@kompose/desktop";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv } from "vite";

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
      // The build fails if server code would reach the browser, also through
      // our own packages, which TanStack doesn't check by default.
      importProtection: {
        client: {
          files: ["**/*.server.*", "**/packages/{auth,db,redis}/src/**"],
        },
        include: ["src/**", "**/packages/*/src/**"],
      },
      // Every other page is a file made at build time.
      prerender: {
        enabled: true,
        filter: ({ path }) => !(path in remadePages),
        // A page that crashes still answers 200, with this mark from React.
        // CI's build would pass if this threw: Nitro catches the error there.
        onSuccess: ({ html, page }) => {
          if (html.includes("<!--$!-->")) {
            console.error(`${page.path} crashed during the build`);
            process.exitCode = 1;
          }
          return { sitemap: { exclude: html.includes('content="noindex"') } };
        },
      },
      sitemap: {
        // Vite reads .env files after this file, so they aren't in process.env.
        host: loadEnv("production", import.meta.dirname, "WEB_URL").WEB_URL,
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
      vercel: {
        // An open tab can load its own version's files after a deploy.
        immutableStaticFiles: true,
        // Nitro's version sets a cookie that keeps an open tab, its API calls
        // too, on the old deployment for up to 12 hours.
        skewProtection: false,
        staticNotFound: true,
      },
    }),
    react({ compiler: true }),
    {
      // Vite reads the top-level folder for a worker's files, and Nitro sets it
      // only per environment. This keeps the task parser's worker and weights
      // with the files an open tab can still load after a deploy.
      configResolved(config) {
        const { client } = config.environments;
        if (!client) {
          throw new Error("Vite has no browser build to keep the worker with");
        }
        config.build.assetsDir = client.build.assetsDir;
      },
      name: "worker-assets",
    },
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
