import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { files, url } from "./sandbox.ts";

/**
 * Sign in to this checkout's sandbox as a browser does, through the app's own
 * Google sign-in, with the sandbox's Google answering. Returns the cookies
 * the app set, as `Set-Cookie` values.
 */
export async function signIn(email: string) {
  // The daemon's own address is plain HTTP, so there is no certificate to
  // trust. The app still needs to see the sandbox's address as the origin.
  const daemon = `http://127.0.0.1:${readFileSync(files.port, "utf8")}`;
  // Each account signs in from its own address, as people do: the app allows
  // one address three sign-ins in ten seconds.
  const hash = createHash("sha256").update(email).digest();
  const from = { "x-forwarded-for": `10.${hash[0]}.${hash[1]}.${hash[2]}` };
  const started = await fetch(`${daemon}/api/auth/sign-in/social`, {
    body: JSON.stringify({ callbackURL: "/", provider: "google" }),
    headers: { ...from, "content-type": "application/json", origin: url },
    method: "POST",
  });
  if (!started.ok) {
    throw new Error(
      `Sign-in as ${email} failed: ${started.status} ${await started.text()}`
    );
  }
  const { url: signInPage } = (await started.json()) as { url: string };
  const picked = await fetch(signInPage, {
    body: new URLSearchParams({ email }),
    method: "POST",
    redirect: "manual",
  });
  const back = new URL(picked.headers.get("location") ?? "");
  const finished = await fetch(daemon + back.pathname + back.search, {
    headers: {
      ...from,
      cookie: started.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .join("; "),
    },
    redirect: "manual",
  });
  const cookies = finished.headers.getSetCookie();
  if (!cookies.some((cookie) => cookie.includes("session_token"))) {
    throw new Error(
      `Sign-in as ${email} failed: ${finished.headers.get("location")}`
    );
  }
  return cookies;
}
