import geistUrl from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2";
import type { Metadata } from "next";
import { preload } from "react-dom";
import Providers from "@/components/providers";

export const rootMetadata: Metadata = {
  description:
    "Kompose merges your calendar, tasks, and integrations into one orchestration canvas for planning your day.",
  title: "kompose — calendar and tasks",
};

/**
 * The <html> shell shared by the two root layouts. /docs has its own
 * (app/(docs)) so the Fumadocs styles load only there; moving between root
 * layouts is a full page load, so that stylesheet never stays attached.
 */
export function RootDocument({ children }: { children: React.ReactNode }) {
  // Use the same content-hashed URL as index.css to avoid a second font request.
  preload(geistUrl, {
    as: "font",
    crossOrigin: "anonymous",
    type: "font/woff2",
  });
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <Providers>
          {/* `pointer-events` of its own: with the body's, the whole page is
              styled again each time a menu opens or closes. A layer over the
              page takes the clicks then (index.css), hence `isolate`. */}
          <div className="bg-background text-foreground pointer-events-auto isolate min-h-svh">
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}
