import type { MutationFilters } from "@tanstack/react-query";

/** For a mutation that only looks something up or opens a sign-in. */
export const SAVES_NOTHING = { savesNothing: true };

/**
 * The changes the server hasn't confirmed: being sent, waiting for their turn
 * or waiting for a connection.
 */
export const UNSAVED_CHANGES: MutationFilters = {
  predicate: ({ meta }) => !meta?.savesNothing,
  status: "pending",
};
