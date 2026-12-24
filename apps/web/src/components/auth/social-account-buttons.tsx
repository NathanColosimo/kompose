"use client";

import { errorMessage } from "@kompose/state/errors";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import {
  authClient,
  extractAuthErrorMessage,
  getElectronAuthQuery,
} from "@/lib/auth-client";
import { calendarDestination } from "@/lib/calendar-link";
import { Button } from "../ui/button";

const PROVIDERS = [
  { id: "google", name: "Google", variant: "default" },
  { id: "apple", name: "Apple", variant: "outline" },
] as const;

type SocialProvider = (typeof PROVIDERS)[number]["id"];

export function SocialAccountButtons() {
  const lastUsedMethod = authClient.getLastUsedLoginMethod();
  const signIn = useMutation({
    mutationFn: async (provider: SocialProvider) => {
      // Runs OAuth in this browser tab. A desktop sign-in request in the URL
      // is forwarded so the app receives the session afterwards.
      const { origin, search } = window.location;
      const query = getElectronAuthQuery();
      const result = await authClient.signIn.social({
        provider,
        ...(query ? { fetchOptions: { query } } : {}),
        callbackURL: origin + calendarDestination("/dashboard", search),
        errorCallbackURL: origin + calendarDestination("/login", search),
      });
      const authError = extractAuthErrorMessage(result);
      if (authError) {
        throw new Error(authError);
      }
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  // Success means the browser is leaving for the provider's sign-in page, so
  // the buttons stay held until it does.
  const busy = signIn.isPending || signIn.isSuccess;
  const { reset } = signIn;

  // Back from the provider, the browser can restore this page as it was left,
  // held; release the buttons.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        reset();
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [reset]);

  const lastUsed = PROVIDERS.find(({ id }) => id === lastUsedMethod);

  return (
    <div className="flex flex-col gap-2.5">
      {PROVIDERS.map(({ id, name, variant }) => (
        <Button
          className="h-11 w-full rounded-xl text-sm"
          disabled={busy}
          key={id}
          onClick={() => signIn.mutate(id)}
          type="button"
          variant={variant}
        >
          {busy && signIn.variables === id
            ? "Connecting…"
            : `Continue with ${name}`}
        </Button>
      ))}
      {lastUsed ? (
        <p className="text-muted-foreground text-center text-xs">
          You last signed in with {lastUsed.name}.
        </p>
      ) : null}
    </div>
  );
}
