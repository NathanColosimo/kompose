import { beforeEach, expect, spyOn, test } from "bun:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { genericOAuth, testUtils } from "better-auth/plugins";
import { DrizzleQueryError } from "drizzle-orm";
import {
  handleLinkConflict,
  keepSignInAccount,
  validateSignInProvider,
} from "./sign-in-providers";

const BASE_URL = "http://localhost:3000";
const SETTINGS_URL = `${BASE_URL}/dashboard/settings`;

interface Row {
  id: string;
  [column: string]: unknown;
}

// The memory adapter replaces a table's array on a write, so read through this.
const database: Record<"account" | "session" | "user" | "verification", Row[]> =
  { account: [], session: [], user: [], verification: [] };

const ada = {
  createdAt: new Date(),
  email: "ada@example.com",
  emailVerified: true,
  id: "user-ada",
  name: "Ada",
  updatedAt: new Date(),
};

function linkedAccount(providerId: string, accountId: string): Row {
  return {
    accountId,
    createdAt: new Date(),
    id: `${providerId}-${accountId}`,
    providerId,
    updatedAt: new Date(),
    userId: ada.id,
  };
}

/** Ada, who signs in with Google. */
beforeEach(() => {
  database.account = [linkedAccount("google", "google-ada")];
  database.session = [];
  database.user = [ada];
  database.verification = [];
});

/** Who WHOOP says came back from its consent screen. */
let whoopProfile = { email: "ada@example.com", id: "whoop-ada" };

/** Better Auth with Kompose's sign-in rules and WHOOP, on an in-memory database. */
const auth = betterAuth({
  account: {
    accountLinking: {
      allowDifferentEmails: true,
      enabled: true,
      trustedProviders: ["google", "apple"],
    },
  },
  baseURL: BASE_URL,
  database: memoryAdapter(database),
  disabledPaths: ["/unlink-account"],
  hooks: { before: handleLinkConflict },
  onAPIError: { throw: true },
  plugins: [
    genericOAuth({
      config: [
        {
          authorizationUrl: "https://api.prod.whoop.com/oauth/oauth2/auth",
          clientId: "test-client",
          clientSecret: "test-secret",
          // Stands in for WHOOP's token and profile endpoints.
          getToken: () => Promise.resolve({ accessToken: "whoop-access" }),
          getUserInfo: () =>
            Promise.resolve({ ...whoopProfile, emailVerified: true }),
          providerId: "whoop",
        },
      ],
    }),
    keepSignInAccount(),
    testUtils(),
  ],
  secret: "test-secret-that-is-at-least-32-characters",
  user: { validateUserInfo: validateSignInProvider },
});

async function signedInAsAda(): Promise<Headers> {
  const { test: helpers } = await auth.$context;
  return helpers.getAuthHeaders({ userId: ada.id });
}

function post(path: string, body: object, headers?: Headers) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", BASE_URL);
  return auth.handler(
    new Request(`${BASE_URL}/api/auth${path}`, {
      body: JSON.stringify(body),
      headers: requestHeaders,
      method: "POST",
    })
  );
}

/** Starts at `path`, approves at WHOOP, and returns Better Auth's answer to the callback. */
async function returnFromWhoop(
  path: "/sign-in/social" | "/link-social",
  headers?: Headers
): Promise<Response> {
  const started = await post(
    path,
    {
      callbackURL: SETTINGS_URL,
      errorCallbackURL: SETTINGS_URL,
      provider: "whoop",
    },
    headers
  );
  const { url } = (await started.json()) as { url: string };
  const state = new URL(url).searchParams.get("state");
  const stateCookies = started.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
  return auth.handler(
    new Request(
      `${BASE_URL}/api/auth/callback/whoop?code=test-code&state=${state}`,
      { headers: { cookie: stateCookies } }
    )
  );
}

test("a linked WHOOP account can't sign in", async () => {
  database.account.push(linkedAccount("whoop", "whoop-ada"));

  const callback = await returnFromWhoop("/sign-in/social");

  expect(callback.headers.get("location")).toContain(
    "error=provider_cannot_sign_in"
  );
  expect(callback.headers.get("set-cookie")).not.toContain("session_token");
  expect(database.session).toEqual([]);
});

test("a WHOOP account with a user's email isn't linked to that user", async () => {
  whoopProfile = { email: ada.email, id: "whoop-someone-else" };

  const callback = await returnFromWhoop("/sign-in/social");

  expect(callback.headers.get("location")).toContain(
    "error=provider_cannot_sign_in"
  );
  expect(database.session).toEqual([]);
  expect(database.account).toMatchObject([{ providerId: "google" }]);
});

test("a WHOOP account can't create a Kompose user", async () => {
  whoopProfile = { email: "grace@example.com", id: "whoop-grace" };

  const callback = await returnFromWhoop("/sign-in/social");

  expect(callback.headers.get("location")).toContain(
    "error=provider_cannot_sign_in"
  );
  expect(database.user).toEqual([ada]);
});

test("a signed-in user links WHOOP", async () => {
  whoopProfile = { email: "ada@whoop.example", id: "whoop-ada" };

  const callback = await returnFromWhoop("/link-social", await signedInAsAda());

  expect(callback.headers.get("location")).toBe(SETTINGS_URL);
  expect(database.account).toMatchObject([
    { providerId: "google" },
    { accountId: "whoop-ada", providerId: "whoop", userId: ada.id },
  ]);
});

// The memory adapter has no unique index. Reject the account insert after
// Better Auth has checked for an existing link, as Postgres does in a race.
async function failLinkInsert(error: Error) {
  const headers = await signedInAsAda();
  const { adapter } = await auth.$context;
  const create = adapter.create;
  const write = spyOn(adapter, "create").mockImplementation((input) => {
    if (input.model === "account") {
      return Promise.reject(error);
    }
    return create(input);
  });
  try {
    return await returnFromWhoop("/link-social", headers);
  } finally {
    write.mockRestore();
  }
}

function uniqueViolation(constraint: string) {
  const cause = Object.assign(new Error("Duplicate key"), {
    code: "23505",
    constraint_name: constraint,
  });
  return new DrizzleQueryError("insert into account", [], cause);
}

test("a concurrent link redirects to the already-linked message", async () => {
  const callback = await failLinkInsert(
    uniqueViolation("account_providerId_accountId_uidx")
  );

  expect(callback.status).toBe(302);
  expect(callback.headers.get("location")).toBe(
    "/oauth/account-already-linked"
  );
});

test("a different unique violation still fails the callback", async () => {
  const error = uniqueViolation("account_pkey");
  await expect(failLinkInsert(error)).rejects.toBe(error);
});

// `plugins.disconnect` unlinks through `auth.api`, which a disabled path
// still answers, with this rule.
test("with WHOOP linked, the last sign-in account can't be unlinked, and no client can ask over HTTP", async () => {
  const whoop = linkedAccount("whoop", "whoop-ada");
  database.account.push(whoop);
  const headers = await signedInAsAda();

  const overHttp = await post(
    "/unlink-account",
    { accountId: whoop.id },
    headers
  );
  expect(overHttp.status).toBe(404);
  expect(database.account).toHaveLength(2);

  await expect(
    auth.api.unlinkAccount({
      body: { accountId: "google-google-ada" },
      headers,
    })
  ).rejects.toMatchObject({
    body: { code: "FAILED_TO_UNLINK_LAST_SIGN_IN_ACCOUNT" },
    status: "BAD_REQUEST",
  });

  await auth.api.unlinkAccount({ body: { accountId: whoop.id }, headers });
  expect(database.account).toMatchObject([{ providerId: "google" }]);
});
