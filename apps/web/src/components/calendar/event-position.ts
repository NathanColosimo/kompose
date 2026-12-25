import { itemKey } from "@kompose/state/agenda-rows";
import type {
  ItemLayout,
  PositionedItem,
} from "@kompose/state/collision-utils";
import { calculateCollisionLayout } from "@kompose/state/collision-utils";
import type {
  DayItem,
  DaySegment,
  ItemsByDay,
  PositionedGoogleEvent,
} from "@kompose/state/day-items";
import {
  eventKey,
  minutesFromMidnight,
  segmentEndMinutes,
} from "@kompose/state/day-items";
import { CALENDAR_DAY_MIN_WIDTH_PX } from "@/state/sidebar";
import { PIXELS_PER_HOUR } from "./constants";

export type TimedRow = Extract<DayItem, { item: DaySegment }>;

// A 154px day fits four starts. At phone widths leave room for a short label.
// More than four only if each is as wide as a day of the week has to be.
export function columnsForDay(width: number) {
  return Math.max(
    1,
    Math.min(4, Math.floor(width / 38)),
    Math.floor(width / CALENDAR_DAY_MIN_WIDTH_PX)
  );
}

export function layoutBlocks(
  rows: TimedRow[],
  maxColumns: number,
  current?: ItemsByDay["timed"]
) {
  // A sync can move an open event to another day. Pin its segment, not its schedule.
  const live = new Map<string, PositionedGoogleEvent>();
  if (current) {
    for (const events of current.values()) {
      for (const event of events) {
        live.set(eventKey(event.source), event);
      }
    }
  }

  const blocks = rows.map((row): PositionedItem & { row: TimedRow } => {
    const id = itemKey(row);
    const event = row.type === "event" && live.get(id);
    const { segmentStart, segmentEnd } = row.item;
    return {
      row: event
        ? { type: "event", item: { ...event, segmentStart, segmentEnd } }
        : row,
      id,
      type: row.type === "event" ? "google-event" : row.type,
      startMinutes: minutesFromMidnight(segmentStart),
      endMinutes: segmentEndMinutes(row.item),
    };
  });
  const layouts = calculateCollisionLayout(blocks, { maxColumns });
  const visible = blocks.flatMap(({ id, row, startMinutes }) => {
    const layout = layouts.get(id);
    if (!layout || (layout.hiddenBy && layout.continuesFrom === null)) {
      return [];
    }
    return [{ id, layout, row, start: layout.continuesFrom ?? startMinutes }];
  });
  // Overlap controls share the right edge. Combine starts closer than one
  // button height (20px = 15 minutes), including the last slot before midnight.
  const overflow: { start: number; end: number; rows: TimedRow[] }[] = [];
  for (const block of blocks) {
    const layout = layouts.get(block.id);
    if (!layout?.hiddenBy) {
      continue;
    }
    const start = Math.min(block.startMinutes, 24 * 60 - 15);
    const end = layout.continuesFrom ?? block.endMinutes;
    const last = overflow.at(-1);
    if (last && start - last.start <= 15) {
      last.rows.push(block.row);
      last.end = Math.max(last.end, end);
    } else {
      if (last) {
        last.end = Math.min(last.end, start);
      }
      overflow.push({ start, end, rows: [block.row] });
    }
  }
  return { visible, overflow };
}

/**
 * Pixels per indent level: the edge and color bar of the item underneath
 * stay in view, and its text stays covered.
 */
const STACK_INDENT_PX = 9;
/** Past these levels only the color bar stays in view, to leave titles room. */
const WIDE_INDENT_LEVELS = 4;
const DEEP_INDENT_PX = 4;

export function blockStyle(
  layout: ItemLayout,
  segment: DaySegment,
  front: number
): React.CSSProperties & { "--block-z": number; "--front-z": number } {
  const { columnIndex, columnSpan, totalColumns, continuesFrom, stackDepth } =
    layout;
  const top = continuesFrom ?? minutesFromMidnight(segment.segmentStart);
  const wideLevels = Math.min(stackDepth, WIDE_INDENT_LEVELS);
  const indent =
    wideLevels * STACK_INDENT_PX + (stackDepth - wideLevels) * DEEP_INDENT_PX;
  const area = `(100% - ${indent}px)`;
  return {
    // Draw by original start even when Tab reaches a continuation later.
    "--block-z": layout.zIndex,
    "--front-z": front,
    height: Math.max(
      continuesFrom === null ? 20 : 0,
      ((segmentEndMinutes(segment) - top) * PIXELS_PER_HOUR) / 60
    ),
    top: (top * PIXELS_PER_HOUR) / 60,
    left: `calc(${area} * ${columnIndex / totalColumns} + ${indent + 1}px)`,
    width: `calc(${area} * ${columnSpan / totalColumns} - 2px)`,
  };
}

/** Resize grips are pointer-only. Times are keyboard editable in the editor. */
export const GRIP_PROPS = { "aria-hidden": true, tabIndex: -1 } as const;
