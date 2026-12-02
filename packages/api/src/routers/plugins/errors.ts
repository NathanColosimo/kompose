import { Schema } from "effect";
import type { PublicError } from "../../errors";

/**
 * Better Auth refused to unlink an account. `message` is its reason, worded
 * for the user: it is the last account they can sign in with.
 */
export class AccountNotUnlinkedError extends Schema.TaggedError<AccountNotUnlinkedError>()(
  "AccountNotUnlinkedError",
  { message: Schema.String }
) {
  get publicError(): PublicError {
    return { code: "BAD_REQUEST", message: this.message };
  }
}
