import "@fontsource-variable/geist";
import geistUrl from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import Providers from "@/components/providers";
import docsCss from "../docs.css?url";
import siteCss from "../index.css?url";

export const Route = createRootRoute({
  component: RootDocument,
  head: ({ matches }) => ({
    links: [
      { href: "/favicon.ico", rel: "icon", sizes: "32x32" },
      {
        as: "font",
        crossOrigin: "anonymous",
        href: geistUrl,
        rel: "preload",
        type: "font/woff2",
      },
      {
        // The Fumadocs styles load only on /docs. Links between it and the
        // rest are full page loads, so neither stylesheet has to be taken off.
        href: matches.at(-1)?.pathname.startsWith("/docs") ? docsCss : siteCss,
        rel: "stylesheet",
      },
    ],
    meta: [
      { charSet: "utf-8" },
      { content: "width=device-width, initial-scale=1", name: "viewport" },
      {
        content:
          "Kompose merges your calendar, tasks, and integrations into one orchestration canvas for planning your day.",
        name: "description",
      },
      { title: "kompose — calendar and tasks" },
    ],
  }),
});

function RootDocument() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="antialiased">
        <Providers>
          <div className="bg-background text-foreground min-h-svh">
            <Outlet />
          </div>
        </Providers>
        <Scripts />
      </body>
    </html>
  );
}
