"use client";

import { mutationOptions, useMutation } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { authClient, extractAuthErrorMessage } from "@/lib/auth-client";

/** Plain-language descriptions of the scopes an MCP client can request. */
const SCOPE_DESCRIPTIONS: Record<string, string> = {
  email: "See your email address",
  offline_access: "Stay connected until you remove it in Settings",
  openid: "Know which Kompose account is yours",
  profile: "See your name and profile picture",
  tasks: "See, create, edit, and delete your tasks, and see your tags",
};

interface ConsentFormProps {
  client: { icon: string | null; name: string; host: string | null };
  scopes: string[];
  userEmail: string;
}

const RETRY_MESSAGE = "Something went wrong. Try again.";

export function consentOptions(submit: typeof authClient.oauth2.consent) {
  return mutationOptions({
    networkMode: "always",
    mutationFn: async (accept: boolean) => {
      let message: string | null;
      try {
        const result = await submit({ accept });
        message = extractAuthErrorMessage(result);
        if (!message && result.data?.url) {
          window.location.href = result.data.url;
          return;
        }
      } catch (cause) {
        throw new Error(RETRY_MESSAGE, { cause });
      }
      throw new Error(message ?? RETRY_MESSAGE);
    },
  });
}

export function ConsentForm({ client, scopes, userEmail }: ConsentFormProps) {
  // oauthProviderClient attaches this page's signed query to the request.
  const consent = useMutation(consentOptions(authClient.oauth2.consent));
  const busy = consent.isPending || consent.isSuccess;

  return (
    <>
      <div className="flex flex-col items-center gap-3 text-center">
        <Avatar className="size-12">
          {client.icon ? (
            <AvatarImage alt={client.name} src={client.icon} />
          ) : null}
          <AvatarFallback>
            {client.name.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <h1 className="font-serif text-2xl text-balance">
          Allow {client.name} to use Kompose?
        </h1>
        {client.host ? (
          <p className="text-muted-foreground text-xs break-all">
            {client.host}
          </p>
        ) : null}
        <p className="text-muted-foreground text-sm">
          Signed in as {userEmail}
        </p>
      </div>
      <div className="flex flex-col gap-2 border-t pt-5">
        <p className="text-sm font-medium">It will be able to:</p>
        <ul className="flex flex-col gap-2 text-sm">
          {scopes.map((scope) => (
            <li className="flex items-start gap-2" key={scope}>
              <Check className="text-muted-foreground mt-0.5 size-4 shrink-0" />
              {SCOPE_DESCRIPTIONS[scope] ?? scope}
            </li>
          ))}
        </ul>
      </div>
      {consent.isError ? (
        <p className="text-destructive text-sm" role="alert">
          {consent.error.message}
        </p>
      ) : null}
      <div className="flex gap-3">
        <Button
          className="h-9 flex-1 text-sm"
          disabled={busy}
          onClick={() => consent.mutate(false)}
          type="button"
          variant="outline"
        >
          {busy && !consent.variables ? "Cancelling…" : "Cancel"}
        </Button>
        <Button
          className="h-9 flex-1 text-sm"
          disabled={busy}
          onClick={() => consent.mutate(true)}
          type="button"
        >
          {busy && consent.variables ? "Allowing…" : "Allow"}
        </Button>
      </div>
    </>
  );
}
