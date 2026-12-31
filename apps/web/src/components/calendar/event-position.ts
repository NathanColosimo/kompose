import { dayRowKey } from "@kompose/state/agenda-rows";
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
import type { WeekBar } from "@kompose/state/month-grid";
import { cn } from "@/lib/utils";
import { PIXELS_PER_HOUR } from "./constants";

/** Override event-surface's border and start stripe where a bar continues. */
export function barEnds({
  continuesAfter,
  continuesBefore,
}: Pick<WeekBar, "continuesAfter" | "continuesBefore">) {
  return {
    className: cn(
      continuesBefore && "rounded-l-none",
      continuesAfter && "rounded-r-none"
    ),
    style: {
      ...(continuesBefore && { borderLeftWidth: 0, boxShadow: "none" }),
      ...(continuesAfter && { borderRightWidth: 0 }),
    },
  };
}

export type TimedRow = Extract<DayItem, { item: DaySegment }>;

// A 154px day fits four starts. At phone widths leave room for a short label.
export function columnsForDay(width: number) {
  return Math.max(1, Math.min(4, Math.floor(width / 38)));
}

export function layoutBlocks(
  rows: TimedRow[],
  maxColumns: number,
  current?: Pick<ItemsByDay, "allDay" | "timed">
) {
  // A sync can move an open event to another day, or make it all day. Pin its
  // segment, not its schedule.
  const live = new Map<string, Partial<PositionedGoogleEvent>>();
  for (const { source } of [...(current?.allDay.values() ?? [])].flat()) {
    live.set(eventKey(source), { source });
  }
  for (const event of [...(current?.timed.values() ?? [])].flat()) {
    live.set(eventKey(event.source), event);
  }

  const blocks = rows.map((row): PositionedItem & { row: TimedRow } => {
    const id = dayRowKey(row, rows);
    const event = row.type === "event" && live.get(id);
    const { segmentStart, segmentEnd } = row.item;
    return {
      row: event
        ? {
            type: "event",
            item: { ...row.item, ...event, segmentStart, segmentEnd },
          }
        : row,
      id,
      startMinutes: minutesFromMidnight(segmentStart),
      endMinutes: segmentEndMinutes(row.item),
    };
  });
  const layouts = calculateCollisionLayout(blocks, { maxColumns });
  const visible: {
    id: string;
    layout: ItemLayout;
    row: TimedRow;
    start: number;
  }[] = [];
  const overflow: {
    start: number;
    end: number;
    rows: { id: string; row: TimedRow }[];
  }[] = [];
  for (const block of blocks) {
    const { id, row, startMinutes } = block;
    const layout = layouts.get(id);
    if (!layout) {
      throw new Error(`Missing calendar layout for block ${id}`);
    }
    if (!layout.hiddenBy || layout.continuesFrom !== null) {
      visible.push({
        id,
        layout,
        row,
        start: layout.continuesFrom ?? startMinutes,
      });
    }
    if (!layout.hiddenBy) {
      continue;
    }
    // Overlap controls share the right edge. Clamp them to fit before
    // midnight and combine starts at most one button height (20px = 15 minutes) apart.
    const start = Math.min(startMinutes, 24 * 60 - 15);
    const end = layout.continuesFrom ?? block.endMinutes;
    const last = overflow.at(-1);
    if (last && start - last.start <= 15) {
      last.rows.push(block);
      last.end = Math.max(last.end, end);
      continue;
    }
    if (last) {
      last.end = Math.min(last.end, start);
    }
    overflow.push({ start, end, rows: [block] });
  }
  return { visible, overflow };
}

/**
 * Pixels per indent level: the edge and color bar of the item underneath
 * stay in view, and its text stays covered.
 */
const STACK_INDENT_PX = 9;
/** Deeper levels stop indenting, so a block never gets too narrow to read. */
const MAX_STACK_INDENT_LEVELS = 4;

export function blockStyle(
  layout: ItemLayout,
  segment: DaySegment,
  front: number
): React.CSSProperties & { "--block-z": number; "--front-z": number } {
  const { columnIndex, columnSpan, totalColumns, continuesFrom, stackDepth } =
    layout;
  const top = continuesFrom ?? minutesFromMidnight(segment.segmentStart);
  const indent =
    Math.min(stackDepth, MAX_STACK_INDENT_LEVELS) * STACK_INDENT_PX;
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
