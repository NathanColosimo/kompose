import { expect, spyOn, test } from "bun:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { testUtils } from "better-auth/plugins";
import { BASE_URL, startOAuth } from "../test/oauth";
import { googleLinkConsent } from "./google-oauth";

// The memory adapter replaces a table's array on a write, so read through this.
const database = {
  account: [] as unknown[],
  session: [],
  user: [],
  verification: [],
};

/** Better Auth with Kompose's Google options, on an in-memory database. */
const auth = betterAuth({
  baseURL: BASE_URL,
  database: memoryAdapter(database),
  plugins: [googleLinkConsent(), testUtils()],
  secret: "test-secret-that-is-at-least-32-characters",
  socialProviders: {
    google: {
      accessType: "offline",
      clientId: "test-client",
      clientSecret: "test-secret",
    },
  },
});

test("linking asks Google for the account chooser and consent", async () => {
  const { test: helpers } = await auth.$context;
  const user = await helpers.saveUser(helpers.createUser());

  const { providerUrl } = await startOAuth(
    auth.handler,
    "/link-social",
    { provider: "google" },
    await helpers.getAuthHeaders({ userId: user.id })
  );

  expect(providerUrl.searchParams.get("prompt")).toBe("select_account consent");
});

test("a sign-in that returns no refresh token keeps the stored one", async () => {
  const googleTokenEndpoint = spyOn(globalThis, "fetch");
  const claims = { email: "ada@example.com", email_verified: true, sub: "ada" };
  const idToken = `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`;

  /** A whole sign-in, where Google answers the code exchange with `tokens`. */
  const signIn = async (tokens: Record<string, string>) => {
    googleTokenEndpoint.mockResolvedValueOnce(
      Response.json({ ...tokens, expires_in: 3600, id_token: idToken })
    );
    const { callback } = await startOAuth(auth.handler, "/sign-in/social", {
      provider: "google",
    });
    await callback();
  };

  // Google sends a refresh token with the first consent, and none after it.
  await signIn({ access_token: "access-1", refresh_token: "refresh-1" });
  await signIn({ access_token: "access-2" });
  googleTokenEndpoint.mockRestore();

  expect(database.account).toMatchObject([
    { accessToken: "access-2", refreshToken: "refresh-1" },
  ]);
});
