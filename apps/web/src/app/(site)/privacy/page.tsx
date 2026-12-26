import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { LegalShell, splitLegalBlocks } from "@/components/legal/legal-shell";

export const metadata: Metadata = {
  description: "Privacy policy for Kompose.",
  title: "Privacy Policy",
};

const SECTION_HEADING_LINE_REGEX = /\n(?=\d+\.\s)/gu;

// Read at build time. The text isn't in documents/ because editing a file there
// doesn't start a web release (documents/ci-cd.md).
const privacySource = readFileSync(
  join(process.cwd(), "content", "legal", "privacy-policy.md"),
  "utf8"
);

const updatedAt =
  privacySource.match(/^Last Updated:\s*(?<updatedAt>.+)$/mu)?.[1] ??
  "2026-03-16";

const privacyBlocks = splitLegalBlocks(
  privacySource
    .replace(/^KOMPOSE PRIVACY POLICY\s*\n\s*\n/u, "")
    .replace(/^Last Updated:.*\n/u, "")
    .replace(/^Effective Date:.*\n/u, "")
    .replace(SECTION_HEADING_LINE_REGEX, "\n\n")
);

export default function PrivacyPage() {
  return (
    <LegalShell
      blocks={privacyBlocks}
      summary="What Kompose collects, why, who it is shared with, and the choices you have."
      title={"Privacy Policy"}
      updatedAt={updatedAt}
    />
  );
}
