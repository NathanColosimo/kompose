import { Schema } from "effect";

/** Cronometer couldn't be reached, or answered with something unexpected. */
export class CronometerApiError extends Schema.TaggedError<CronometerApiError>()(
  "CronometerApiError",
  {
    cause: Schema.Unknown,
    message: Schema.String,
    operation: Schema.String,
    status: Schema.NullOr(Schema.Number),
  }
) {
  /** What the API sends the client; the other fields stay on the server. */
  get publicError() {
    return {
      code: "BAD_GATEWAY",
      message: "Cronometer request failed. Try again.",
    } as const;
  }
}

/**
 * Cronometer refused the email and password. `two-factor` is an account with
 * two-factor authentication, which a stored password can't sign in to.
 */
export class CronometerSignInError extends Schema.TaggedError<CronometerSignInError>()(
  "CronometerSignInError",
  { reason: Schema.Literals(["invalid-credentials", "two-factor"]) }
) {
  get publicError() {
    return {
      code: "BAD_REQUEST",
      message:
        this.reason === "two-factor"
          ? "This Cronometer account uses two-factor authentication, which Kompose can't sign in with yet."
          : "Cronometer didn't accept that email and password.",
    } as const;
  }
}

/** The session is no longer valid. Signing in again gives a new one. */
export class CronometerSessionExpiredError extends Schema.TaggedError<CronometerSessionExpiredError>()(
  "CronometerSessionExpiredError",
  {}
) {}
