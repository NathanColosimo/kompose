import { Effect } from "effect";

/**
 * One of a handler's `errors` constructors, for an error its contract declares
 * without data. `cause` keeps the caught error in traces; it isn't sent.
 */
type MakeClientError<E> = (options: { cause: unknown; message?: string }) => E;

/**
 * For `Effect.catchTags` in a handler: fails with an error the contract
 * declares, with the contract's message. Use it for an error whose own
 * `message` is for logs, such as a provider's failure.
 */
export const sendAs =
  <E>(makeClientError: MakeClientError<E>) =>
  (cause: unknown) =>
    Effect.fail(makeClientError({ cause }));

/**
 * Like `sendAs`, but the client gets the caught error's own message. Only for
 * an error class whose `message` is written for the user.
 */
export const sendMessageAs =
  <E>(makeClientError: MakeClientError<E>) =>
  (cause: { readonly message: string }) =>
    Effect.fail(makeClientError({ cause, message: cause.message }));
