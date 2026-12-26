import type { Announcements, UniqueIdentifier } from "@dnd-kit/core";

// What a screen reader says while something is dragged. By default dnd-kit
// reads out ids. A drop is silent: its place was said on the way there.

/** "Book flights, 2 of 4", in a list whose order can change. */
export const placeInList = (
  name: string | undefined,
  index: number,
  total: number
) => `${name}, ${index + 1} of ${total}`;

/** `placeInList` for a list put in order by dragging. */
export function sortAnnouncements(
  items: { id: UniqueIdentifier; name: string }[]
): Announcements {
  const say = (dragged: UniqueIdentifier, place: UniqueIdentifier) =>
    placeInList(
      items.find(({ id }) => id === dragged)?.name,
      items.findIndex(({ id }) => id === place),
      items.length
    );
  return {
    onDragCancel: ({ active }) => say(active.id, active.id),
    onDragEnd: () => undefined,
    onDragOver: ({ active, over }) => say(active.id, (over ?? active).id),
    onDragStart: ({ active }) => say(active.id, active.id),
  };
}
