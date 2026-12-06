/**
 * Horizontal layout for overlapping calendar items (web + native).
 *
 * Items are grouped in start order. An item joins the latest group when it
 * overlaps one of its members and starts within 30 minutes of the group's
 * first item; otherwise it starts a new group. Members of a group sit side
 * by side, splitting the group's width.
 *
 * No item is covered before one line of it shows. When an item would start
 * within 15 minutes of a member it overlaps, it sits beside that member: if
 * the member joined its group late, the two (and anything after the member)
 * move into a new group stacked on the earlier members, so those still show
 * 15 minutes or more; otherwise the item joins the group.
 *
 * Each group is indented one level deeper than the deepest earlier group
 * still running when it starts, and runs to the right edge. So a long block
 * keeps its full width, and a meeting that starts inside it sits on top with
 * a small indent, leaving the block's edge (and its title, above) in view.
 */

/** Items starting closer together than this sit side by side. */
const SIDE_BY_SIDE_THRESHOLD_MINUTES = 30;

/**
 * No item is stacked over before this much of it shows: one line of title
 * (20px on web; 15pt on a phone, where a covered strip uses a 12pt line).
 */
const MIN_SHOWN_MINUTES = 15;

export interface PositionedItem {
  /** End time in minutes from midnight */
  endMinutes: number;
  id: string;
  /** Start time in minutes from midnight */
  startMinutes: number;
  type: "task" | "google-event" | "workout";
}

export interface ItemLayout {
  /** Column within the item's group, from 0. */
  columnIndex: number;
  /** Consecutive group columns the item spans (1 = its own column). */
  columnSpan: number;
  /**
   * Which group the item is in, counted from the day's first. Its members
   * share the group's width, so a renderer can treat them as one cluster.
   */
  group: number;
  /**
   * Indent level: how many groups run underneath this one. Renderers indent
   * by this much, then split the rest of the width into `totalColumns`.
   */
  stackDepth: number;
  /** Columns in the item's group. */
  totalColumns: number;
  /**
   * Minutes from the item's start until a deeper group is drawn over it (its
   * whole drawn length if none is). Renderers fit the item's text into this
   * part, so it isn't cut off mid-line by the item on top.
   */
  uncoveredMinutes: number;
  zIndex: number;
}

interface Group {
  depth: number;
  members: PositionedItem[];
  start: number;
}

function itemsOverlap(a: PositionedItem, b: PositionedItem): boolean {
  return a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes;
}

function isRunningAt(item: PositionedItem, minutes: number): boolean {
  return item.startMinutes <= minutes && item.endMinutes > minutes;
}

/** Indent level for a group starting at `minutes`: one past the deepest running. */
function depthAt(groups: Group[], minutes: number): number {
  let depth = 0;
  for (const group of groups) {
    if (group.members.some((member) => isRunningAt(member, minutes))) {
      depth = Math.max(depth, group.depth + 1);
    }
  }
  return depth;
}

/** The first member `item` overlaps that started under 15 minutes before it. */
function crowdedMember(
  item: PositionedItem,
  group: Group
): PositionedItem | undefined {
  return group.members.find(
    (member) =>
      itemsOverlap(member, item) &&
      item.startMinutes - member.startMinutes < MIN_SHOWN_MINUTES
  );
}

/**
 * Where to split `group` so that `item` and the members from that point on
 * form a new group stacked on the rest, with every member that stays still
 * showing 15 minutes. Null when no such point exists (the item then joins).
 */
function splitPoint(
  group: Group,
  item: PositionedItem,
  crowded: PositionedItem
): number | null {
  let start = crowded.startMinutes;
  while (true) {
    if (start <= group.start) {
      return null;
    }
    const split = start;
    const moved = [
      ...group.members.filter((member) => member.startMinutes >= split),
      item,
    ];
    // A staying member that started under 15 minutes before the split, and
    // would be covered by the moved ones, has to move too.
    const tooClose = group.members.find(
      (member) =>
        member.startMinutes < split &&
        split - member.startMinutes < MIN_SHOWN_MINUTES &&
        moved.some((other) => itemsOverlap(member, other))
    );
    if (!tooClose) {
      return split;
    }
    start = tooClose.startMinutes;
  }
}

/** Split items into side-by-side groups and give each its indent level. */
function groupItems(sorted: PositionedItem[]): Group[] {
  const groups: Group[] = [];
  for (const item of sorted) {
    const latest = groups.at(-1);
    const crowded = latest && crowdedMember(item, latest);
    const split = latest && crowded ? splitPoint(latest, item, crowded) : null;
    if (latest && split !== null) {
      // Move the members from the split on into a new group with the item,
      // stacked on the members that stay.
      const moved = latest.members.filter(
        (member) => member.startMinutes >= split
      );
      latest.members = latest.members.filter(
        (member) => member.startMinutes < split
      );
      groups.push({
        depth: depthAt(groups, split),
        members: [...moved, item],
        start: split,
      });
      continue;
    }
    if (
      latest &&
      (crowded ||
        (item.startMinutes - latest.start < SIDE_BY_SIDE_THRESHOLD_MINUTES &&
          latest.members.some((member) => itemsOverlap(member, item))))
    ) {
      latest.members.push(item);
      continue;
    }
    groups.push({
      depth: depthAt(groups, item.startMinutes),
      members: [item],
      start: item.startMinutes,
    });
  }
  return groups;
}

/** When a later, deeper group first covers `item`, in minutes from its start. */
function uncoveredMinutes(
  item: PositionedItem,
  group: Group,
  later: Group[]
): number {
  let uncovered = item.endMinutes - item.startMinutes;
  for (const other of later) {
    if (
      other.depth > group.depth &&
      other.start < item.endMinutes &&
      other.members.some((member) => itemsOverlap(member, item))
    ) {
      uncovered = Math.min(uncovered, other.start - item.startMinutes);
    }
  }
  return Math.max(uncovered, 0);
}

/** First-fit columns within a group, then widen each item into free columns. */
function layoutGroup(
  group: Group,
  groupIndex: number,
  later: Group[],
  zIndexOf: Map<string, number>,
  result: Map<string, ItemLayout>
): void {
  const columns: PositionedItem[][] = [];
  const columnOf = new Map<string, number>();
  for (const member of group.members) {
    let index = columns.findIndex((column) =>
      column.every((other) => !itemsOverlap(member, other))
    );
    if (index === -1) {
      index = columns.length;
      columns.push([]);
    }
    columns[index]?.push(member);
    columnOf.set(member.id, index);
  }

  for (const member of group.members) {
    const columnIndex = columnOf.get(member.id) ?? 0;
    let columnSpan = 1;
    for (let next = columnIndex + 1; next < columns.length; next += 1) {
      if (columns[next]?.some((other) => itemsOverlap(member, other))) {
        break;
      }
      columnSpan += 1;
    }
    result.set(member.id, {
      columnIndex,
      columnSpan,
      group: groupIndex,
      stackDepth: group.depth,
      totalColumns: columns.length,
      uncoveredMinutes: uncoveredMinutes(member, group, later),
      zIndex: zIndexOf.get(member.id) ?? 1,
    });
  }
}

/**
 * Lay out one day at a time; startMinutes/endMinutes are relative to that day.
 * `minDrawnMinutes` is the shortest block the caller draws (its minimum
 * height in minutes): items are laid out as drawn, so a 5-minute task and
 * the one right after it sit side by side instead of hiding each other.
 */
export function calculateCollisionLayout(
  items: PositionedItem[],
  { minDrawnMinutes = 15 }: { minDrawnMinutes?: number } = {}
): Map<string, ItemLayout> {
  const drawn = items.map((item) => ({
    ...item,
    endMinutes: Math.max(item.endMinutes, item.startMinutes + minDrawnMinutes),
  }));
  // Earlier first; for equal starts the longer item goes first, underneath.
  const sorted = drawn.sort(
    (a, b) =>
      a.startMinutes - b.startMinutes ||
      b.endMinutes - b.startMinutes - (a.endMinutes - a.startMinutes)
  );
  // Later starts render on top so stacked items keep their titles visible.
  const zIndexOf = new Map(sorted.map((item, index) => [item.id, index + 1]));

  const result = new Map<string, ItemLayout>();
  const groups = groupItems(sorted);
  for (const [index, group] of groups.entries()) {
    layoutGroup(group, index, groups.slice(index + 1), zIndexOf, result);
  }
  return result;
}
