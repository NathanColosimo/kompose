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
 * A wide day needn't cover anything: items that overlap, directly or through
 * others, are one group where no more than `maxBeside` run at once.
 */

/** Items starting closer together than this sit side by side. */
const SIDE_BY_SIDE_THRESHOLD_MINUTES = 30;

/**
 * No item is stacked over before this much of it shows: one line of title
 * (20px on web; 15pt on a phone, where a covered strip uses a 12pt line).
 */
const MIN_SHOWN_MINUTES = 15;
const MIN_DRAWN_MINUTES = 15;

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
  /** The items side by side share this number. */
  group: number;
  /**
   * The drawn item this one is hidden behind at its start (the last lane's),
   * or null. Still set when the rest of it is drawn later (`continuesFrom`).
   */
  hiddenBy: string | null;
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

/** Split items into side-by-side groups and give each its indent level. */
function groupItems(sorted: DrawnItem[]): Group[] {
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

/** All or none of the items that overlap: lanes can't change partway down one. */
function groupBeside(sorted: DrawnItem[], maxBeside: number): Group[] {
  const runs: Group[] = [];
  for (const item of sorted) {
    const latest = runs.at(-1);
    if (latest?.members.some((member) => itemsOverlap(member, item))) {
      latest.members.push(item);
    } else {
      runs.push({ depth: 0, members: [item], start: item.startMinutes });
    }
  }
  return runs.flatMap((run) => {
    const options = { maxColumns: maxBeside + 1, resumes: false };
    const { lanes } = lanesOf(run.members, options);
    return lanes.length > maxBeside ? groupItems(run.members) : run;
  });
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
}

interface LaneOptions {
  maxColumns: number;
  resumes: boolean;
}

function laneEnd(lane: LaneSegment[]): number {
  return lane.at(-1)?.end ?? Number.NEGATIVE_INFINITY;
}

/**
 * `members` come in start order. One that finds no lane is hidden behind
 * the last lane's item. If it `resumes`, the rest of it is drawn once a
 * lane frees while it still runs, so no lane looks free while an item runs.
 */
function lanesOf(
  members: DrawnItem[],
  { maxColumns, resumes }: LaneOptions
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
      lane.push({ end: rest.actualEnd, item: rest, start: at });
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
        if (resumes) {
          waiting.push(member);
        }
      }
    }
  }
  resumeBefore(Number.POSITIVE_INFINITY);
  return { hiddenBy, lanes };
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
  index: number,
  later: Group[],
  options: LaneOptions,
  zIndexOf: Map<string, number>,
  result: Map<string, ItemLayout>
): void {
  const { hiddenBy, lanes: columns } = lanesOf(group.members, options);
  const shared = {
    group: index,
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
    const place = placement.get(member.id);
    const behind = hiddenBy.get(member.id) ?? null;
    if (!place) {
      result.set(member.id, {
        ...shared,
        columnIndex: 0,
        columnSpan: 1,
        continuesFrom: null,
        hiddenBy: behind,
        uncoveredMinutes: 0,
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
 * Items are laid out as drawn, 15 minutes at least, so a 5-minute task and
 * the one right after it sit side by side instead of hiding each other.
 * An item that finds none of `maxColumns` free is hidden, and `resumes` says
 * whether the rest of it is drawn when one frees.
 */
export function calculateCollisionLayout(
  items: PositionedItem[],
  {
    maxBeside = 1,
    maxColumns = Number.POSITIVE_INFINITY,
    resumes = true,
  }: Partial<LaneOptions> & { maxBeside?: number } = {}
): Map<string, ItemLayout> {
  const drawn = items.map((item) => ({
    ...item,
    actualEnd: item.endMinutes,
    endMinutes: Math.max(
      item.endMinutes,
      item.startMinutes + MIN_DRAWN_MINUTES
    ),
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
  const groups = groupBeside(sorted, maxBeside);
  for (const [index, group] of groups.entries()) {
    layoutGroup(
      group,
      index,
      groups.slice(index + 1),
      { maxColumns, resumes },
      zIndexOf,
      result
    );
  }
  return result;
}
