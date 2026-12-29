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

// A burst of unauthorized queries can mean the session ended on the server.
// Refetch cancels any check in flight, so only the first failure starts one.
export function recheckSession(session: {
  data: unknown;
  isRefetching: boolean;
  refetch: () => void;
}) {
  if (session.data && !session.isRefetching) {
    session.refetch();
  }
}
