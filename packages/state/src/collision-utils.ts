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
 *
 * With `stacks: false` nothing is stacked: every item that overlaps a
 * member of the latest group joins it, in a lane of its own (`lanesOf`,
 * `fittedLanes`, `laneLayout`).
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
   * Minutes from midnight from which an item hidden at its start is drawn,
   * in a lane that freed; null when it is drawn from its start, or not at all.
   */
  continuesFrom: number | null;
  /**
   * The drawn item this one is hidden behind at its start (the last lane's),
   * or null. Still set when the rest of it is drawn later (`continuesFrom`).
   */
  hiddenBy: string | null;
  /** Which rail, from the left, for a long item drawn as one; null for any other. */
  rail: number | null;
  /** Rails beside the group: its lanes split the width left of them. */
  rails: number;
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

/** Layout extends short blocks for drawing, but a hidden block can only
 * resume while the appointment itself is still running. */
interface DrawnItem extends PositionedItem {
  actualEnd: number;
}

interface Group {
  depth: number;
  members: DrawnItem[];
  start: number;
}

function itemsOverlap(a: DrawnItem, b: DrawnItem): boolean {
  return a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes;
}

function isRunningAt(item: DrawnItem, minutes: number): boolean {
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
function crowdedMember(item: DrawnItem, group: Group): DrawnItem | undefined {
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
  item: DrawnItem,
  crowded: DrawnItem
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

/**
 * Split items into side-by-side groups and give each its indent level; with
 * `stacks` false, into groups of every item that overlaps another, at one
 * level.
 */
function groupItems(sorted: DrawnItem[], stacks: boolean): Group[] {
  const groups: Group[] = [];
  for (const item of sorted) {
    const latest = groups.at(-1);
    if (!stacks) {
      if (latest?.members.some((member) => itemsOverlap(member, item))) {
        latest.members.push(item);
      } else {
        groups.push({ depth: 0, members: [item], start: item.startMinutes });
      }
      continue;
    }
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
  item: DrawnItem,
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

/** An item's drawn part in a lane: all of it, or the rest from `start`. */
interface LaneSegment {
  end: number;
  item: DrawnItem;
  start: number;
}

interface Lanes {
  /** Every item hidden at its start, the drawn rest of one included. */
  hiddenBy: Map<string, string>;
  lanes: LaneSegment[][];
  /** Items still waiting after the final lane frees. */
  unseen: number;
}

function laneEnd(lane: LaneSegment[]): number {
  return lane.at(-1)?.end ?? Number.NEGATIVE_INFINITY;
}

/**
 * `members` come in start order. One that finds no lane is hidden behind
 * the last lane's item; once a lane frees while it still runs, the rest of
 * it is drawn there, so no lane looks free while an item runs.
 */
function lanesOf(
  members: DrawnItem[],
  maxColumns: number,
  minContinuation: number
): Lanes {
  const lanes: LaneSegment[][] = [];
  const hiddenBy = new Map<string, string>();
  const waiting: DrawnItem[] = [];
  /** Draws the rest of hidden items in the lanes that free before `time`. */
  const resumeBefore = (time: number) => {
    while (waiting.length > 0) {
      let freed: {
        at: number;
        lane: LaneSegment[];
        rest: DrawnItem;
      } | null = null;
      for (const lane of lanes) {
        const at = laneEnd(lane);
        const rest = waiting.find(
          (item) => item.startMinutes <= at && at < item.actualEnd
        );
        if (rest && at < time && (!freed || at < freed.at)) {
          freed = { at, lane, rest };
        }
      }
      if (!freed) {
        return;
      }
      const { at, lane, rest } = freed;
      waiting.splice(waiting.indexOf(rest), 1);
      lane.push({
        end: Math.max(rest.actualEnd, at + minContinuation),
        item: rest,
        start: at,
      });
    }
  };
  for (const member of members) {
    resumeBefore(member.startMinutes);
    const segment = {
      end: member.endMinutes,
      item: member,
      start: member.startMinutes,
    };
    const free = lanes.find((lane) => laneEnd(lane) <= member.startMinutes);
    if (free) {
      free.push(segment);
    } else if (lanes.length < maxColumns) {
      lanes.push([segment]);
    } else {
      const behind = lanes.at(-1)?.at(-1);
      if (behind) {
        hiddenBy.set(member.id, behind.item.id);
        waiting.push(member);
      }
    }
  }
  resumeBefore(Number.POSITIVE_INFINITY);
  return { hiddenBy, lanes, unseen: waiting.length };
}

/** Fewer lanes while an item drawn in one would have too little room for its title (`laneFits`). */
function fittedLanes(
  members: DrawnItem[],
  { laneFits, maxColumns, minContinuation }: LaneOptions,
  rails: number
): Lanes {
  let columns = Math.min(maxColumns, members.length);
  while (true) {
    const fitted = lanesOf(members, columns, minContinuation);
    const count = fitted.lanes.length;
    const fits =
      !laneFits ||
      fitted.lanes.every((lane) =>
        lane.every(({ item }) => laneFits(item.id, count, rails))
      );
    if (fits || count <= 1) {
      return fitted;
    }
    columns = count - 1;
  }
}

/** Items longer than `railMinutes` are rails beside the lanes, where that hides fewer items. */
function laneLayout(
  members: DrawnItem[],
  options: LaneOptions
): Lanes & { rails: DrawnItem[] } {
  const all = fittedLanes(members, options, 0);
  const rails = members.filter(
    (member) => member.endMinutes - member.startMinutes > options.railMinutes
  );
  // Multiple rails can consume a narrow day, leaving no room for a title.
  if (all.unseen === 0 || rails.length !== 1) {
    return { ...all, rails: [] };
  }
  const rest = fittedLanes(
    members.filter((member) => !rails.includes(member)),
    options,
    rails.length
  );
  return rest.unseen < all.unseen ? { ...rest, rails } : { ...all, rails: [] };
}

/**
 * Whether an item's title can be read in a lane of a group with `lanes`
 * lanes and `rails` rails beside them.
 */
type LaneFits = (id: string, lanes: number, rails: number) => boolean;

interface LaneOptions {
  laneFits?: LaneFits;
  maxColumns: number;
  minContinuation: number;
  railMinutes: number;
}

/** How many lanes, from `columnIndex` rightwards, are free from `start` to `end`. */
function freeSpan(
  columns: LaneSegment[][],
  columnIndex: number,
  { start, end }: LaneSegment
): number {
  let span = 1;
  for (const column of columns.slice(columnIndex + 1)) {
    if (column.some((slot) => slot.start < end && start < slot.end)) {
      break;
    }
    span += 1;
  }
  return span;
}

/** Lanes within a group, then widen each item into free columns. */
function layoutGroup(
  group: Group,
  later: Group[],
  options: LaneOptions,
  zIndexOf: Map<string, number>,
  result: Map<string, ItemLayout>
): void {
  const {
    hiddenBy,
    lanes: columns,
    rails,
  } = laneLayout(group.members, options);
  const shared = {
    rails: rails.length,
    stackDepth: group.depth,
    totalColumns: columns.length,
  };
  const placement = new Map<
    string,
    { columnIndex: number; segment: LaneSegment }
  >();
  for (const [columnIndex, column] of columns.entries()) {
    for (const segment of column) {
      placement.set(segment.item.id, { columnIndex, segment });
    }
  }

  for (const member of group.members) {
    const rail = rails.indexOf(member);
    const place = placement.get(member.id);
    const behind = hiddenBy.get(member.id) ?? null;
    if (!place) {
      result.set(member.id, {
        ...shared,
        columnIndex: 0,
        columnSpan: 1,
        continuesFrom: null,
        hiddenBy: behind,
        rail: rail >= 0 ? rail : null,
        uncoveredMinutes:
          rail >= 0 ? member.endMinutes - member.startMinutes : 0,
        zIndex: zIndexOf.get(member.id) ?? 1,
      });
      continue;
    }
    const { columnIndex, segment } = place;
    result.set(member.id, {
      ...shared,
      columnIndex,
      columnSpan: freeSpan(columns, columnIndex, segment),
      continuesFrom: behind === null ? null : segment.start,
      hiddenBy: behind,
      rail: null,
      uncoveredMinutes:
        behind === null
          ? uncoveredMinutes(member, group, later)
          : segment.end - segment.start,
      zIndex: zIndexOf.get(member.id) ?? 1,
    });
  }
}

/**
 * Lay out one day at a time; startMinutes/endMinutes are relative to that day.
 * `minDrawnMinutes` is the shortest block the caller draws (its minimum
 * height in minutes): items are laid out as drawn, so a 5-minute task and
 * the one right after it sit side by side instead of hiding each other.
 * `stacks: false` puts every overlapping item side by side, in at most
 * `maxColumns` lanes, with long items as rails where `railMinutes` says.
 */
export function calculateCollisionLayout(
  items: PositionedItem[],
  {
    laneFits,
    maxColumns = Number.POSITIVE_INFINITY,
    minDrawnMinutes = 15,
    railMinutes = Number.POSITIVE_INFINITY,
    stacks = true,
  }: Partial<Omit<LaneOptions, "minContinuation">> & {
    minDrawnMinutes?: number;
    stacks?: boolean;
  } = {}
): Map<string, ItemLayout> {
  const drawn = items.map((item) => ({
    ...item,
    actualEnd: item.endMinutes,
    endMinutes: Math.max(item.endMinutes, item.startMinutes + minDrawnMinutes),
  }));
  // Earlier first; for equal starts the longer item goes first, underneath.
  // At the same time by id: a save can change the order they come in.
  const sorted = drawn.sort(
    (a, b) =>
      a.startMinutes - b.startMinutes ||
      b.endMinutes - b.startMinutes - (a.endMinutes - a.startMinutes) ||
      (a.id < b.id ? -1 : 1)
  );
  // Later starts render on top so stacked items keep their titles visible.
  const zIndexOf = new Map(sorted.map((item, index) => [item.id, index + 1]));

  const result = new Map<string, ItemLayout>();
  const groups = groupItems(sorted, stacks);
  // Native lanes draw a resumed block at the minimum height too. Stacked
  // web blocks draw only the remaining time, down to the scheduled end.
  const minContinuation = stacks ? 0 : minDrawnMinutes;
  for (const [index, group] of groups.entries()) {
    layoutGroup(
      group,
      groups.slice(index + 1),
      { laneFits, maxColumns, minContinuation, railMinutes },
      zIndexOf,
      result
    );
  }
  return result;
}
