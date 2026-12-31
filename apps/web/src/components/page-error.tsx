import { Button } from "@/components/ui/button";

export function PageError() {
  return (
    // In a row, so it also fits the desktop command bar's 80 px window.
    <div className="bg-background flex min-h-svh flex-wrap content-center items-center justify-center gap-4 p-4 text-center">
      <h1 className="text-xl font-medium">Something went wrong</h1>
      <Button onClick={() => window.location.reload()} size="lg">
        Reload
      </Button>
    </div>
  );
}
