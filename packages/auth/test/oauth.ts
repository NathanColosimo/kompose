import type { Auth } from "better-auth";
import { z } from "zod";

export const BASE_URL = "http://localhost:3000";

export function postAuth(
  handler: Auth["handler"],
  path: string,
  body: object,
  headers?: Headers
) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", BASE_URL);
  return handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      body: JSON.stringify(body),
      headers: requestHeaders,
      method: "POST",
    })
  );
}

export async function startOAuth(
  handler: Auth["handler"],
  path: "/sign-in/social" | "/link-social",
  body: { provider: string; [key: string]: string },
  headers?: Headers
) {
  const started = await postAuth(handler, path, body, headers);
  const { url } = z.object({ url: z.string() }).parse(await started.json());
  const providerUrl = new URL(url);

  function callback() {
    const state = providerUrl.searchParams.get("state");
    const cookie = started.headers
      .getSetCookie()
      .map((setCookie) => setCookie.split(";")[0])
      .join("; ");
    return handler(
      new Request(
        `${BASE_URL}/api/auth/callback/${body.provider}?code=test-code&state=${state}`,
        { headers: { cookie } }
      )
    );
  }

  return { callback, providerUrl };
}
