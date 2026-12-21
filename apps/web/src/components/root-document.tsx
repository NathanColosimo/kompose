import type { Metadata } from "next";
import { preload } from "react-dom";
import Providers from "@/components/providers";
import sentientUprightUrl from "@/fonts/Sentient-Variable.woff2";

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
  // Every page uses Sentient, including docs titles. Fetch it with the HTML
  // instead of after the CSS is parsed. The import resolves to the same
  // content-hashed, immutable URL the stylesheet uses.
  preload(sentientUprightUrl, {
    as: "font",
    crossOrigin: "anonymous",
    type: "font/woff2",
  });
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <Providers>
          <div className="bg-background text-foreground min-h-svh">
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}
