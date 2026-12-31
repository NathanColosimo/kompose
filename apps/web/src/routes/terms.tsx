import { createFileRoute } from "@tanstack/react-router";
import { LegalShell, splitLegalBlocks } from "@/components/legal/legal-shell";
// Not in documents/, because editing a file there doesn't start a web release
// (documents/ci-cd.md).
import termsSource from "../../content/legal/terms-of-service.md?raw";

const summary =
  "The rules for using Kompose, and what you and Kompose each agree to.";

export const Route = createFileRoute("/terms")({
  component: TermsPage,
  head: () => ({
    meta: [
      { title: "Terms of Service" },
      { content: summary, name: "description" },
    ],
  }),
});

const [, dateLine, ...termsBlocks] = splitLegalBlocks(termsSource);
const updatedAt = dateLine?.replace(/^Last Updated:\s*/u, "") ?? "2026-03-16";

function TermsPage() {
  return (
    <LegalShell
      blocks={termsBlocks}
      summary={summary}
      title="Terms of Service"
      updatedAt={updatedAt}
    />
  );
}
