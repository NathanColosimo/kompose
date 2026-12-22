import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { LegalShell } from "@/components/legal/legal-shell";

export const metadata: Metadata = {
  description: "Privacy policy for Kompose.",
  title: "Privacy Policy",
};

const SECTION_HEADING_LINE_REGEX = /\n(?=\d+\.\s)/gu;

// Read the source legal doc at build time so the public page stays in sync.
const privacySource = readFileSync(
  join(process.cwd(), "..", "..", "documents", "privacy-policy.md"),
  "utf8"
);

const updatedAt =
  privacySource.match(/^Last Updated:\s*(?<updatedAt>.+)$/mu)?.[1] ??
  "2026-03-16";

const privacyContent = privacySource
  .replace(/^KOMPOSE PRIVACY POLICY\s*\n\s*\n/u, "")
  .replace(/^Last Updated:.*\n/u, "")
  .replace(/^Effective Date:.*\n/u, "")
  .replace(SECTION_HEADING_LINE_REGEX, "\n\n")
  .trim();

const privacyBlocks = privacyContent.split(/\n\s*\n/u).flatMap((block) => {
  const trimmed = block.trim();
  return trimmed ? [trimmed] : [];
});

const sectionHeadingPattern = /^\d+\.\s/u;

function normalizeBlockText(block: string) {
  return block.replace(/^\s+/gmu, "").trim();
}

function getParagraphLines(block: string) {
  return normalizeBlockText(block)
    .split("\n")
    .flatMap((line) => {
      const trimmed = line.trim();
      return trimmed ? [trimmed] : [];
    });
}

export default function PrivacyPage() {
  return (
    <LegalShell
      summary="What Kompose collects, why, who it is shared with, and the choices you have."
      title={"Privacy Policy"}
      updatedAt={updatedAt}
    >
      {privacyBlocks.map((block) => {
        const text = normalizeBlockText(block);
        const isHeading = sectionHeadingPattern.test(text);

        if (isHeading) {
          return (
            <section className="space-y-3" key={text}>
              <h2 className="text-2xl font-semibold tracking-tight">{text}</h2>
            </section>
          );
        }

        const lines = getParagraphLines(block);

        return (
          <section className="space-y-3" key={text}>
            {lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </section>
        );
      })}
    </LegalShell>
  );
}
