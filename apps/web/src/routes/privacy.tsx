import { createFileRoute } from "@tanstack/react-router";
import { LegalShell, splitLegalBlocks } from "@/components/legal/legal-shell";
// Not in documents/, because editing a file there doesn't start a web release
// (documents/ci-cd.md).
import privacySource from "../../content/legal/privacy-policy.md?raw";

const summary =
  "What Kompose collects, why, who it is shared with, and the choices you have.";

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
  head: () => ({
    meta: [
      { title: "Privacy Policy" },
      { content: summary, name: "description" },
    ],
  }),
});

const SECTION_HEADING_LINE_REGEX = /\n(?=\d+\.\s)/gu;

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

function PrivacyPage() {
  return (
    <LegalShell
      blocks={privacyBlocks}
      summary={summary}
      title="Privacy Policy"
      updatedAt={updatedAt}
    />
  );
}
