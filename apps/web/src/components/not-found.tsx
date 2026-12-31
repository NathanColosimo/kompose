import { Button } from "@/components/ui/button";

export function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-medium">Page not found</h1>
      <Button asChild size="lg">
        <a href="/dashboard">Open calendar</a>
      </Button>
    </main>
  );
}
