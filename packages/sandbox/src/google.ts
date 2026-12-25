/**
 * The sandbox's Google. Any email address signs in, and a new one is a new
 * Google account, so tests and people make up the accounts they need.
 */
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";
import { defineEmulator } from "emulate";

/** Google's hosts. The server's calls to them come here instead (guard.ts). */
export const GOOGLE_HOSTS = [
  "accounts.google.com",
  "oauth2.googleapis.com",
  "www.googleapis.com",
];

/** What a signed-in account let an app do. `audience` is the app's client ID. */
interface Grant {
  audience: string;
  email: string;
  scope: string;
}

interface State {
  /** One-use codes from the sign-in page, each with its PKCE challenge. */
  codes: Record<string, Grant & { challenge: string }>;
  refreshTokens: Record<string, Grant>;
}

const token = () => randomBytes(24).toString("base64url");
const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");

// ID tokens are checked against these keys only when they are issued, so a
// new pair for each daemon is enough.
const KEY_ID = "sandbox";
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });

function idToken(email: string, audience: string) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "RS256", kid: KEY_ID, typ: "JWT" })}.${encode({
    aud: audience,
    email,
    email_verified: true,
    exp: now + 3600,
    iat: now,
    iss: "https://accounts.google.com",
    name: email.split("@")[0],
    // Google's account IDs are long numbers. The same email is always the
    // same account, whichever daemon issues the token.
    sub: BigInt(
      `0x${createHash("sha256").update(email).digest("hex").slice(0, 16)}`
    ).toString(),
  })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), keys.privateKey).toString("base64url")}`;
}

const SIGN_IN_PAGE = `<!doctype html>
<title>Sandbox Google</title>
<meta name="viewport" content="width=device-width">
<body style="font: 16px system-ui; max-width: 24rem; margin: 20vh auto; padding: 0 1rem">
<form method="post">
  <h1 style="font-size: 1.25rem">Sign in to the sandbox</h1>
  <p>This stands in for Google. Any address works, and a new one is a new account.</p>
  <input name="email" type="email" value="demo@kompose.test" required autofocus style="font: inherit; width: 100%; box-sizing: border-box; padding: 0.5rem">
  <p><button style="font: inherit; padding: 0.5rem 1rem">Continue</button></p>
</form>`;

export const google = defineEmulator<State>({
  name: "google",
  state: () => ({ codes: {}, refreshTokens: {} }),
  setup({ app, state }) {
    // accounts.google.com: where the app sends the browser to sign in.
    app.get("/o/oauth2/v2/auth", (c) => c.html(SIGN_IN_PAGE));
    app.post("/o/oauth2/v2/auth", async (c) => {
      const { email } = await c.req.parseBody();
      const code = token();
      state.codes[code] = {
        audience: c.req.query("client_id") ?? "",
        challenge: c.req.query("code_challenge") ?? "",
        email: `${email}`,
        scope: c.req.query("scope") ?? "",
      };
      const back = new URL(c.req.query("redirect_uri") ?? "");
      back.searchParams.set("code", code);
      back.searchParams.set("state", c.req.query("state") ?? "");
      return c.redirect(back.href, 302);
    });

    // oauth2.googleapis.com: a code or a refresh token for an access token.
    app.post("/token", async (c) => {
      const form = await c.req.parseBody();
      let grant: Grant | undefined;
      let refreshToken: string | undefined;
      if (form.grant_type === "refresh_token") {
        grant = state.refreshTokens[`${form.refresh_token}`];
      } else {
        const code = state.codes[`${form.code}`];
        delete state.codes[`${form.code}`];
        const challenge = createHash("sha256")
          .update(`${form.code_verifier}`)
          .digest("base64url");
        if (code?.challenge === challenge) {
          const { audience, email, scope } = code;
          grant = { audience, email, scope };
          // Google sends a refresh token with this exchange only.
          refreshToken = token();
          state.refreshTokens[refreshToken] = grant;
        }
      }
      if (!grant) {
        return c.json({ error: "invalid_grant" }, 400);
      }
      return c.json({
        // No API here takes one yet.
        access_token: token(),
        expires_in: 3599,
        id_token: idToken(grant.email, grant.audience),
        refresh_token: refreshToken,
        scope: grant.scope,
        token_type: "Bearer",
      });
    });

    // www.googleapis.com: the keys ID tokens are signed with.
    app.get("/oauth2/v3/certs", (c) =>
      c.json({
        keys: [
          {
            ...keys.publicKey.export({ format: "jwk" }),
            alg: "RS256",
            kid: KEY_ID,
            use: "sig",
          },
        ],
      })
    );
  },
});
