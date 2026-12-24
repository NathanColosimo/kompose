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
  // fetch rejects with a TypeError when the network request itself fails.
  if (error instanceof TypeError) {
    return OFFLINE_MESSAGE;
  }
  return error instanceof Error && error.message
    ? error.message
    : UNEXPECTED_MESSAGE;
}

/** Whether the server rejected a request as signed out. */
export function isUnauthorized(error: Error): boolean {
  return error instanceof ORPCError && error.code === "UNAUTHORIZED";
}

/**
 * Whether asking again brings the same answer: signed out, or no access to
 * the linked account. Anything else can pass, as Google's own failures do.
 */
export function isLockedOut(error: unknown): boolean {
  return (
    error instanceof ORPCError &&
    (error.code === "UNAUTHORIZED" || error.code === "PRECONDITION_FAILED")
  );
}
