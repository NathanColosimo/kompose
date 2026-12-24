import type { PositionedItem } from "@kompose/state/collision-utils";
import { calculateCollisionLayout } from "@kompose/state/collision-utils";

/** From this width a short block can lie over a long one and both be read. */
const STACKED_AREA_PT = 90;
/** What a block over another leaves of it in view: its edge and colour bar. */
const STACK_INDENT_PT = 9;
/** Blocks deeper than this step in by less: what's left has to hold a title. */
const FULL_INDENT_LEVELS = 4;
/** Just the colour bar of the block under it, or that one goes out of view. */
const DEEP_STACK_INDENT_PT = 4;

/**
 * Where each can have a lane this wide, none lies over another. Two don't fit
 * in a usual phone's day (367pt at most): there a long block keeps its width.
 */
const SIDE_BY_SIDE_LANE_PT = 185;

/** Beside a narrow block's title: its ring, border, colour bar and padding. */
const NARROW_CHROME_PT = 11;
/**
 * Seven letters of a narrow block's 10pt type. With the chrome, two lanes
 * side by side in a 3-day column have this on a 375pt phone.
 */
const MIN_LANE_TITLE_PT = 35;

/** `scale` is the text scale. */
export function laneCount(width: number, scale: number): number {
  const lane = NARROW_CHROME_PT + MIN_LANE_TITLE_PT * scale;
  return Math.max(1, Math.min(4, Math.floor(width / lane)));
}

/** What the thin bar of an item with no room for a block takes. */
export const HIDDEN_BAR_ROOM_PT = 6;
/** Bars side by side. More would leave the blocks no room for a title. */
const MAX_BAR_SLOTS = 3;

/** Across the day's block area, in points. */
export interface BlockPlace {
  /** How many blocks run under it. */
  depth: number;
  left: number;
  width: number;
  zIndex: number;
}

/** Items with no room for a block that overlap, one after another. */
export interface HiddenRun {
  bars: {
    id: string;
    /** From the right, 0 first. */
    slot: number;
  }[];
  endMinutes: number;
  startMinutes: number;
}

function overlap(a: PositionedItem, b: PositionedItem): boolean {
  return a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes;
}

/** An item longer than this gives its place to others where that hides fewer. */
const LONG_MINUTES = 180;

/** The items, in start order, that find a day's one lane taken. */
function hiddenInOneLane(items: PositionedItem[]): PositionedItem[] {
  let end = Number.NEGATIVE_INFINITY;
  return items.filter((item) => {
    if (item.startMinutes < end) {
      return true;
    }
    end = item.endMinutes;
    return false;
  });
}

function hiddenInNarrowDay(items: PositionedItem[]): PositionedItem[] {
  let fewest = hiddenInOneLane(items);
  for (const long of items) {
    if (long.endMinutes - long.startMinutes > LONG_MINUTES) {
      const hidden = hiddenInOneLane(items.filter((item) => item !== long));
      if (hidden.length + 1 < fewest.length) {
        fewest = [long, ...hidden];
      }
    }
  }
  return fewest;
}

/**
 * `hidden` comes in start order. In a narrow day the bars share one place,
 * the later over the earlier: a second place would leave the block beside
 * them no room for a title.
 */
function runsOf(hidden: PositionedItem[], isNarrow: boolean): HiddenRun[] {
  const runs: HiddenRun[] = [];
  let slotEnds: number[] = [];
  for (const { endMinutes, id, startMinutes } of hidden) {
    let run = runs.at(-1);
    if (!run || run.endMinutes <= startMinutes) {
      run = { bars: [], endMinutes, startMinutes };
      runs.push(run);
      slotEnds = [];
    }
    const free = slotEnds.findIndex((end) => isNarrow || end <= startMinutes);
    const slot = Math.min(
      free === -1 ? slotEnds.length : free,
      MAX_BAR_SLOTS - 1
    );
    run.bars.push({ id, slot });
    run.endMinutes = Math.max(run.endMinutes, endMinutes);
    slotEnds[slot] = endMinutes;
  }
  return runs;
}

/**
 * Where a day's items go across it. A block that starts 30 minutes or more
 * into another lies over it; those that start closer together are side by
 * side, and so are all of them where the day is wide enough. A narrow day has
 * one lane, and nothing lies over anything. An item with no room for a block
 * is a thin bar at the day's right, over all its time.
 */
export function dayLayout(
  timed: PositionedItem[],
  {
    areaWidth,
    minDrawnMinutes,
    textScale,
  }: { areaWidth: number; minDrawnMinutes: number; textScale: number }
): { places: Map<string, BlockPlace>; runs: HiddenRun[] } {
  // As drawn. The longer of two that start together goes first, underneath.
  // At the same time by id: a save can change the order they come in.
  const items = timed
    .map((item) => ({
      ...item,
      endMinutes: Math.max(
        item.endMinutes,
        item.startMinutes + minDrawnMinutes
      ),
    }))
    .sort(
      (a, b) =>
        a.startMinutes - b.startMinutes ||
        b.endMinutes - a.endMinutes ||
        (a.id < b.id ? -1 : 1)
    );
  const maxBeside = Math.floor(areaWidth / SIDE_BY_SIDE_LANE_PT);
  const stacked =
    areaWidth >= STACKED_AREA_PT
      ? calculateCollisionLayout(items, {
          maxBeside,
          maxColumns: Math.max(maxBeside, laneCount(areaWidth, textScale)),
          resumes: false,
        })
      : null;
  const narrow = new Set(stacked ? [] : hiddenInNarrowDay(items));
  const hidden = items.filter(
    (item) => narrow.has(item) || stacked?.get(item.id)?.hiddenBy
  );

  const runs = runsOf(hidden, stacked === null);
  const slots = new Map(
    runs.flatMap(({ bars }) => bars.map(({ id, slot }) => [id, slot]))
  );

  const places = new Map<string, BlockPlace>();
  for (const item of items) {
    if (slots.has(item.id)) {
      continue;
    }
    const layout = stacked?.get(item.id);
    const depth = layout?.stackDepth ?? 0;
    // Blocks side by side leave the same room, so their lanes stay aligned.
    const beside = layout
      ? items.filter(({ id }) => stacked?.get(id)?.group === layout.group)
      : [item];
    const barsBeside = Math.max(
      0,
      ...hidden
        .filter(
          (other) =>
            (stacked?.get(other.id)?.stackDepth ?? 0) <= depth &&
            beside.some((block) => overlap(block, other))
        )
        .map(({ id }) => (slots.get(id) ?? 0) + 1)
    );
    const levels = Math.min(depth, FULL_INDENT_LEVELS);
    const indent =
      levels * STACK_INDENT_PT + (depth - levels) * DEEP_STACK_INDENT_PT;
    // The left lane under it stays in view at its left. A right one would
    // seem to end where it starts, so it leaves a strip of that at its right.
    const coversLane = items.some((under) => {
      const place = places.get(under.id);
      return (
        place !== undefined &&
        place.depth < depth &&
        place.left >= indent &&
        beside.some((block) => overlap(block, under))
      );
    });
    const strips = barsBeside + (coversLane ? 1 : 0);
    const lane =
      (areaWidth - indent - strips * HIDDEN_BAR_ROOM_PT) /
      (layout?.totalColumns ?? 1);
    places.set(item.id, {
      depth,
      left: indent + lane * (layout?.columnIndex ?? 0),
      width: lane * (layout?.columnSpan ?? 1),
      zIndex: layout?.zIndex ?? 1,
    });
  }
  return { places, runs };
}
