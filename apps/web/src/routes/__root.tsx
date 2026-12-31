import "@fontsource-variable/geist";
import geistUrl from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url";
import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
  useMatches,
  useRouter,
} from "@tanstack/react-router";
import linkPreview from "@/components/marketing/link-preview.jpg";
import Providers from "@/components/providers";
import docsCss from "../docs.css?url";
import siteCss from "../index.css?url";

/** Also on the home page, and in the preview of a link to someone's dashboard. */
export const description =
  "Kompose brings your to-dos, deadlines, and Google Calendar events together in one desktop app.";

export const Route = createRootRoute({
  component: RootDocument,
  head: ({ matches }) => ({
    links: [
      { href: "/favicon.ico", rel: "icon", sizes: "16x16 32x32 48x48" },
      { href: "/apple-touch-icon.png", rel: "apple-touch-icon" },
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
      { content: description, name: "description" },
      { title: "Kompose – Calendar and Tasks" },
    ],
  }),
});

/** What link previews show, from each page's own title and description. */
function LinkPreviewTags() {
  const { origin } = useRouter();
  const matches = useMatches();
  const meta = matches.flatMap((match) => match.meta ?? []);
  const url = `${origin}${matches.at(-1)?.pathname}`;
  return (
    <>
      <link href={url} rel="canonical" />
      <meta content={url} property="og:url" />
      <meta content="website" property="og:type" />
      <meta content="Kompose" property="og:site_name" />
      <meta
        content={meta.findLast((tag) => tag?.title)?.title}
        property="og:title"
      />
      <meta
        content={meta.findLast((tag) => tag?.name === "description")?.content}
        property="og:description"
      />
      <meta content={`${origin}${linkPreview}`} property="og:image" />
      <meta content="1200" property="og:image:width" />
      <meta content="630" property="og:image:height" />
      <meta
        content="Your whole week, in one place. A work week in Kompose, with tasks and calendar events side by side."
        property="og:image:alt"
      />
      <meta content="summary_large_image" name="twitter:card" />
    </>
  );
}

function RootDocument() {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <LinkPreviewTags />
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
