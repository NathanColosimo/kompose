import { ORPCError } from "@orpc/client";

const UNEXPECTED_MESSAGE = "Something went wrong. Try again.";
const OFFLINE_MESSAGE =
  "Couldn't reach Kompose. Check your connection and try again.";

/**
 * The text to show a user for a failed request. The API writes the message of
 * every error it sends except unexpected 500s, which get a generic one.
 */
export function errorMessage(error: unknown): string {
  if (error instanceof ORPCError) {
    return error.code === "INTERNAL_SERVER_ERROR"
      ? UNEXPECTED_MESSAGE
      : error.message;
  }
  const message = error instanceof Error ? error.message : "";
  // When the network request itself fails, fetch rejects with a TypeError,
  // and Expo's fetch with an Error whose message starts this way.
  if (error instanceof TypeError || message.startsWith("fetch failed")) {
    return OFFLINE_MESSAGE;
  }
  return message || UNEXPECTED_MESSAGE;
}

/** Whether the server rejected a request as signed out. */
export function isUnauthorized(error: Error): boolean {
  return error instanceof ORPCError && error.code === "UNAUTHORIZED";
}

/** An undo would write over what another device wrote. */
export class ChangedSinceError extends Error {
  override message = "It has changed since, so it stays as it is.";
}

/**
 * Whether a change of a task was refused, as it would be each time. From the
 * server those are all the errors its contract declares. Google's has some
 * that pass.
 */
export function isRefused(error: Error): boolean {
  return (
    error instanceof ChangedSinceError ||
    (error instanceof ORPCError && error.defined)
  );
}
