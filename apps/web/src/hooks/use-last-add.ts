import type { CreateEventInput } from "@kompose/api/routers/google-cal/contract";
import type { CreateTaskInput, Task } from "@kompose/api/routers/task/contract";
import { EVENT_CREATE_KEY } from "@kompose/state/hooks/use-google-event-mutations";
import { TASK_CREATE_KEY } from "@kompose/state/hooks/use-tasks";
import { useMutationState } from "@tanstack/react-query";

/** What was added. TanStack can't type what the mutation with a key sends and gets. */
export type Added =
  | { event: CreateEventInput["event"]; kind: "event" }
  | { kind: "task"; savedId: string | undefined; task: CreateTaskInput };

/** The last task or event added after `seenAt`. An add that failed has its own notice. */
export function useLastAdd(seenAt: number) {
  const last = useMutationState({
    filters: {
      predicate: ({ options: { mutationKey } }) =>
        mutationKey === TASK_CREATE_KEY || mutationKey === EVENT_CREATE_KEY,
    },
    select: ({ options, state }) => ({ ...state, key: options.mutationKey }),
  }).at(-1);
  if (!last || last.status === "error" || last.submittedAt <= seenAt) {
    return null;
  }
  const added: Added =
    last.key === EVENT_CREATE_KEY
      ? { event: (last.variables as CreateEventInput).event, kind: "event" }
      : {
          kind: "task",
          savedId: (last.data as Task[] | undefined)?.at(0)?.id,
          task: last.variables as CreateTaskInput,
        };
  return { added, addedAt: last.submittedAt };
}
