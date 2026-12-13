import type { TaskBlockDecoded } from "@kompose/api/routers/task/contract";
import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import type { BlockState } from "@kompose/state/task-blocks";
import { blockState, workedLabel } from "@kompose/state/task-blocks";
import { atom, useAtomValue } from "jotai";
import { CircleCheck, CircleDashed } from "lucide-react-native";
import { useMemo } from "react";
import type { BlockDetail } from "./calendar-blocks";

/** A split task's block and whether it was worked, as of now. */
export interface StatedBlock {
  block: TaskBlockDecoded;
  state: BlockState;
}

/**
 * A split task's block with its state, drawn again only when the state
 * changes: an unconfirmed block turns "needs confirming" as it ends. Null
 * for a task's own slot.
 */
export function useStatedBlock(
  block: TaskBlockDecoded | null,
  timeZone: string
): StatedBlock | null {
  const statedAtom = useMemo(
    () =>
      atom((get) =>
        block
          ? blockState(block, { now: get(nowZonedDateTimeAtom), timeZone })
          : null
      ),
    [block, timeZone]
  );
  const state = useAtomValue(statedAtom);
  return block && state ? { block, state } : null;
}

/** What a split task's block says first: its worked time, or that it needs it. */
export function blockDetail({ block, state }: StatedBlock): BlockDetail | null {
  if (block.workedMinutes !== null) {
    return {
      icon: CircleCheck,
      label: workedLabel(block.workedMinutes),
      needsLabel: true,
    };
  }
  return state === "needsConfirming"
    ? { icon: CircleDashed, label: "Needs confirming", needsLabel: true }
    : null;
}
