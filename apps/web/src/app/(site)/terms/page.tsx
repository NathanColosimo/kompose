import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { LegalShell } from "@/components/legal/legal-shell";

export const metadata: Metadata = {
  description: "Terms of Service for Kompose.",
  title: "Terms of Service",
};

// Read the source legal doc at build time so the public page stays in sync.
const termsSource = readFileSync(
  join(process.cwd(), "..", "..", "documents", "terms-of-service.md"),
  "utf8"
);

const termsBlocks = termsSource.split(/\n\s*\n/u).flatMap((block) => {
  const trimmed = block.trim();
  return trimmed ? [trimmed] : [];
});

const updatedAt =
  termsBlocks[1]?.replace(/^Last Updated:\s*/u, "") ?? "2026-03-16";
const contentBlocks = termsBlocks.slice(2);
const sectionHeadingPattern = /^\d+\.\s/u;

function normalizeBlockText(block: string) {
  return block.replace(/^\s+/gmu, "").trim();
}

export default function TermsPage() {
  return (
    <LegalShell
      summary="The rules for using Kompose, and what you and Kompose each agree to."
      title="Terms of Service"
      updatedAt={updatedAt}
    >
      {contentBlocks.map((block) => {
        const text = normalizeBlockText(block);
        const isHeading = sectionHeadingPattern.test(text);

        if (isHeading) {
          return (
            <section className="space-y-3" key={text}>
              <h2 className="text-2xl font-semibold tracking-tight">{text}</h2>
            </section>
          );
        }

        return (
          <section className="space-y-3" key={text}>
            <p>{text}</p>
          </section>
        );
      })}
    </LegalShell>
  );
}
