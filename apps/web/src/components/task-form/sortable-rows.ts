import { PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import type { useSortable } from "@dnd-kit/sortable";

export function useRowSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
}

export function sortableRowStyle(
  transform: ReturnType<typeof useSortable>["transform"],
  transition: string | undefined
) {
  return {
    transform: transform
      ? `translate3d(0, ${Math.round(transform.y)}px, 0)`
      : undefined,
    transition,
  };
}
