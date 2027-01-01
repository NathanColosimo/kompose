import { MalformedResponseError, ORPCError } from "@orpc/client";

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
  // What fetch rejects with when no answer comes: a browser's, its time
  // limit's, and Expo's.
  if (
    error instanceof TypeError ||
    (error instanceof Error &&
      (error.name === "TimeoutError" ||
        error.message.startsWith("fetch failed")))
  ) {
    return OFFLINE_MESSAGE;
  }
  return error instanceof Error && error.message
    ? error.message
    : UNEXPECTED_MESSAGE;
}

/** Whether the server answered with an error, so sending again won't help. */
export const isRefusal = (error: unknown) =>
  error instanceof ORPCError || error instanceof MalformedResponseError;

/** Whether the server rejected a request as signed out. */
export function isUnauthorized(error: Error): boolean {
  return error instanceof ORPCError && error.code === "UNAUTHORIZED";
}

/** What Better Auth's session store holds. */
interface SessionAnswer {
  data: unknown;
  isRefetching: boolean;
  refetch: () => void;
}

// A burst of unauthorized queries can mean the session ended on the server.
// Refetch cancels any check in flight, so only the first failure starts one.
export function recheckSession(answer: unknown) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Better Auth types it `any`
  const session = answer as SessionAnswer | undefined;
  if (session?.data && !session.isRefetching) {
    session.refetch();
  }
}
