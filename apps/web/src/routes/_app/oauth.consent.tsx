import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { auth } from "@kompose/auth";
import { clientHost } from "@kompose/auth/mcp";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { z } from "zod";
import { ConsentForm } from "@/components/auth/consent-form";

/**
 * Better Auth redirects here during an MCP client's OAuth flow with a signed
 * query (client_id, scope, ...). Verify it server-side before showing it.
 */
const getConsentRequest = createServerFn()
  .validator(z.string())
  .handler(async ({ data: search }) => {
    const query = new URLSearchParams(search);
    const { secret } = await auth.$context;
    const clientId = query.get("client_id");
    if (
      !(clientId && (await verifyOAuthQueryParams(query.toString(), secret)))
    ) {
      return {
        error:
          "This authorization link is invalid or expired. Start connecting again from your AI app.",
      };
    }

    const headers = getRequestHeaders();
    const session = await auth.api.getSession({ headers });
    if (!session) {
      throw redirect({ href: `/login?${query.toString()}` });
    }

    const client = await auth.api
      .getOAuthClientPublic({ headers, query: { client_id: clientId } })
      .catch(() => null);
    if (!client) {
      return { error: "This app isn't registered with Kompose." };
    }

    const host = clientHost(clientId);
    return {
      client: {
        icon: client.logo_uri ?? null,
        name: client.client_name ?? host ?? clientId,
        host,
      },
      scopes: query.get("scope")?.split(" ").filter(Boolean) ?? [],
      userEmail: session.user.email,
    };
  });

export const Route = createFileRoute("/_app/oauth/consent")({
  component: ConsentPage,
  head: () => ({ meta: [{ title: "Allow access - Kompose" }] }),
  loader: ({ location }) => getConsentRequest({ data: location.searchStr }),
  // The page is made at build time, before there is a request to check.
  ssr: false,
});

function ConsentPage() {
  const request = Route.useLoaderData();
  return (
    <main className="bg-background text-foreground flex min-h-svh items-center justify-center p-6">
      <section className="bg-card flex w-full max-w-sm flex-col gap-6 rounded-xl border p-6 shadow-sm sm:p-8">
        {"error" in request ? (
          <p className="text-muted-foreground text-center text-sm">
            {request.error}
          </p>
        ) : (
          <ConsentForm {...request} />
        )}
      </section>
    </main>
  );
}
