import { randomBytes } from "node:crypto";
import { keeper, url } from "./sandbox.ts";

/**
 * Sign in to this checkout's sandbox as a browser does, through the app's own
 * Google sign-in, with the sandbox's Google answering.
 */
export async function signIn(email: string) {
  // The daemon's own address is plain HTTP, so there is no certificate to
  // trust. The app still needs to see the sandbox's address as the origin.
  const port = keeper()?.port;
  if (!port) {
    throw new Error("This checkout has no sandbox. Run `bun sandbox up`.");
  }
  const daemon = `http://127.0.0.1:${port}`;
  // Each account comes from its own address, as different people do: the app
  // allows one address three sign-ins in ten seconds, and a hundred calls a
  // minute to any other sign-in route.
  const from = { "x-forwarded-for": `10.${randomBytes(3).join(".")}` };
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
  // The answer also clears the cookies the sign-in itself used. Sent back as
  // they are, those empty values would break the account's next sign-in.
  const session = finished.headers
    .getSetCookie()
    .find((cookie) => cookie.includes("session_token"));
  if (!session) {
    throw new Error(
      `Sign-in as ${email} failed: ${finished.headers.get("location")}`
    );
  }
  const [pair = ""] = session.split(";");
  return {
    /** Where to send the account's requests: the daemon, over plain HTTP. */
    address: daemon,
    /** What makes a request the account's. */
    headers: { ...from, cookie: pair, origin: url },
    /** The same session, as the `Set-Cookie` value a browser takes. */
    setCookie: session,
  };
}
