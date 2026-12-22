import type { CreateTaskInput, Task } from "@kompose/api/routers/task/contract";
import { TASK_CREATE_KEY } from "@kompose/state/hooks/use-tasks";
import { useMutationState } from "@tanstack/react-query";

/** The last task added after `seenAt`. An add that failed has its own notice. */
export function useLastAdd(seenAt: number) {
  const last = useMutationState({
    filters: { mutationKey: TASK_CREATE_KEY },
    select: ({ state }) => state,
  }).at(-1);
  if (!last || last.status === "error" || last.submittedAt <= seenAt) {
    return null;
  }
  return {
    addedAt: last.submittedAt,
    // TanStack can't type what the mutation with that key sends and gets.
    savedId: (last.data as Task[] | undefined)?.at(0)?.id,
    task: last.variables as CreateTaskInput,
  };
}
