import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/oauth/account-already-linked")({
  component: AccountAlreadyLinkedPage,
  head: () => ({ meta: [{ content: "noindex", name: "robots" }] }),
});

function AccountAlreadyLinkedPage() {
  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <section className="bg-card flex w-full max-w-sm flex-col gap-4 rounded-xl border p-6 text-center shadow-sm sm:p-8">
        <h1 className="text-xl font-medium">This account is already linked</h1>
        <p className="text-muted-foreground text-sm">
          Check your linked accounts in Kompose Settings. If you don’t see this
          account there, try linking a different one.
        </p>
        <Button asChild size="lg">
          <Link to="/dashboard/settings">Open web settings</Link>
        </Button>
      </section>
    </main>
  );
}
