import { pluginConnectionsQueryOptions } from "@kompose/state/atoms/plugin-connections";
import { tagsQueryOptions } from "@kompose/state/atoms/tags";
import { tasksQueryOptions } from "@kompose/state/atoms/tasks";
import type { QueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { createQueryClient, orpc } from "@/utils/orpc";

let asked: { queryClient: QueryClient; userId: string } | undefined;

/**
 * Asks for what the first screens show as soon as the saved session is read.
 * Drawing them holds the JS thread, so what they ask for themselves leaves a
 * sixth of a second later. Settles once that has left, or without a session.
 */
export const launchReadsAsked = new Promise<unknown>((resolve) => {
  const { session } = authClient.$store.atoms;
  const read = ({ data, isPending }: typeof session.value) => {
    if (!data && isPending) {
      return;
    }
    stop();
    if (!data) {
      resolve(undefined);
      return;
    }
    const queryClient = createQueryClient();
    queryClient.prefetchQuery(tasksQueryOptions(orpc));
    queryClient.prefetchQuery(tagsQueryOptions(orpc));
    queryClient.prefetchQuery(pluginConnectionsQueryOptions(orpc));
    asked = { queryClient, userId: data.user.id };
    // Each request first reads the cookie, and reads wait in line. Once this
    // one is done, theirs are too. If it fails, the app still has to open.
    setTimeout(() => authClient.getCookie().then(resolve, resolve), 0);
  };
  const stop = session.listen(read);
  // `listen` only tells of changes: a hot reload finds the session read.
  read(session.value);
});

/** A user's query client. At launch, the one their data was asked for with. */
export function startQueryClient(userId: string | undefined) {
  const launch = asked;
  asked = undefined;
  return launch && launch.userId === userId
    ? launch.queryClient
    : createQueryClient();
}
