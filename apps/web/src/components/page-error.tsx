import type { ErrorComponentProps } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export function PageError({ error }: ErrorComponentProps) {
  return (
    // In a row, so it also fits the desktop command bar's 80 px window.
    <div className="bg-background flex min-h-svh items-center justify-center gap-6 p-4">
      <div className="max-w-md">
        <h1 className="text-xl font-medium">Something went wrong</h1>
        <p className="text-muted-foreground text-sm wrap-anywhere [@media(height<100px)]:line-clamp-1">
          {String(error)}
        </p>
      </div>
      <Button onClick={() => window.location.reload()} size="lg">
        Reload
      </Button>
    </div>
  );
}
