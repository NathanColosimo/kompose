import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import { LegalShell, splitLegalBlocks } from "@/components/legal/legal-shell";

export const metadata: Metadata = {
  description: "Terms of Service for Kompose.",
  title: "Terms of Service",
};

// Read the source legal doc at build time so the public page stays in sync.
const termsSource = readFileSync(
  join(process.cwd(), "..", "..", "documents", "terms-of-service.md"),
  "utf8"
);

const [, dateLine, ...termsBlocks] = splitLegalBlocks(termsSource);
const updatedAt = dateLine?.replace(/^Last Updated:\s*/u, "") ?? "2026-03-16";

export default function TermsPage() {
  return (
    <LegalShell
      blocks={termsBlocks}
      summary="The rules for using Kompose, and what you and Kompose each agree to."
      title="Terms of Service"
      updatedAt={updatedAt}
    />
  );
}
