import { withSoftHyphens } from "@kompose/state/soft-hyphens";
import {
  formatClockTime,
  formatTimeRange,
} from "@kompose/state/temporal-utils";
import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import type { Temporal } from "temporal-polyfill";
import { formatTime } from "@/lib/temporal-utils";
import { cn } from "@/lib/utils";

/** Sets --event for the event-surface utility; falls back to the ink color. */
export function eventColor(color: string | null | undefined) {
  return { "--event": color ?? "var(--foreground)" } as CSSProperties;
}

/**
 * Secondary text on a tint, at AA contrast on Google's colors in both themes.
 * The line height rides on the size: tailwind-merge drops a separate
 * leading-* that comes before a text-* size.
 */
const META = "text-[11px]/[14px] text-foreground/80 dark:text-foreground/70";

export interface BlockDetail {
  icon: LucideIcon;
  label: string;
  /**
   * Show only with the whole label: the icon alone says nothing (a due
   * date's icon without its date).
   */
  needsLabel?: boolean;
  /** Prefix of the label to keep with the icon, such as a strain score. */
  short?: string;
}

/** Two details can read alike ("0/1" checked and "0/1" subtasks), never with one icon. */
export function detailKey({
  icon,
  label,
}: Pick<BlockDetail, "icon" | "label">) {
  return `${icon.displayName}:${label}`;
}

interface BlockContentProps {
  /** Free text under everything else, shown in whatever room is left. */
  description?: string | null;
  /** Extra facts after the time, such as a meeting link, place, or tag. */
  details?: BlockDetail[];
  /** End of the visible part; with `start` it sets how much fits. */
  end: Temporal.ZonedDateTime;
  /** The whole item's end, for the time text. Defaults to `end`. */
  shownEnd?: Temporal.ZonedDateTime;
  /** The whole item's start, for the time text. Defaults to `start`. */
  shownStart?: Temporal.ZonedDateTime;
  start: Temporal.ZonedDateTime;
  /** Done tasks: muted and struck through. */
  struck?: boolean;
  title: string;
  /**
   * Minutes before a later item is drawn over this one (ItemLayout). The
   * text fits that part, top-aligned, so it isn't cut off mid-line.
   */
  uncoveredMinutes?: number;
}

/**
 * Title lines by height. A narrow block (under 5.5rem) gives the title one
 * more line from an hour, with its start time under it from 45 minutes.
 */
function titleClampClass(isTall: boolean, hasTwoTitleLines: boolean) {
  if (isTall) {
    return "@max-[5.5rem]:line-clamp-3 line-clamp-2";
  }
  if (hasTwoTitleLines) {
    return "line-clamp-2";
  }
  return "@max-[5.5rem]:line-clamp-2 truncate @max-[5.5rem]:whitespace-normal";
}

/**
 * A detail on a line that wraps onto a hidden second line, so anything that
 * doesn't fit drops out whole, in order. The icon and label are separate
 * items: the icon stays when only it fits, and the label shows only when
 * all of it fits. A detail that needs its label is one item, shown whole or
 * not at all. Once something drops, everything after it drops too, so
 * nothing leaves a gap.
 */
function InlineDetail({ icon: Icon, label, needsLabel, short }: BlockDetail) {
  const icon = <Icon aria-hidden className="size-3 shrink-0" />;
  if (short) {
    // Let the unit wrap away whole. Cancel the line gap so the label's
    // own space separates the value and unit.
    const unit = label.slice(short.length);
    return (
      <>
        <span className="flex shrink-0 items-center gap-0.5 whitespace-nowrap">
          {icon}
          {short}
        </span>
        {unit ? (
          <span className="-ml-1.5 shrink-0 whitespace-pre">{unit}</span>
        ) : null}
      </>
    );
  }
  if (needsLabel) {
    return (
      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
        {icon}
        {label}
      </span>
    );
  }
  // -ml-0.5 pulls the label to 4px from its icon inside the line's 6px gap.
  return (
    <>
      {icon}
      <span className="-ml-0.5 shrink-0 whitespace-nowrap">{label}</span>
    </>
  );
}

/**
 * The text inside a timed calendar block. How much shows depends on the
 * block's length: under 30 minutes is one line with the start time, under
 * an hour adds the time range, and longer blocks give the title two lines
 * and list the details one per line. Below an hour the details sit beside
 * the time, labeled where they fit. From 30 minutes the description fills
 * whatever room is left.
 */
export function BlockContent({
  description,
  details = [],
  end,
  shownEnd,
  shownStart,
  start,
  struck = false,
  title,
  uncoveredMinutes,
}: BlockContentProps) {
  const drawnMinutes = Math.round(end.since(start).total({ unit: "minutes" }));
  const minutes = Math.min(drawnMinutes, uncoveredMinutes ?? drawnMinutes);
  const isCovered = minutes < drawnMinutes;
  const titleClass = cn(
    "min-w-0 text-xs leading-4 font-medium",
    struck ? "text-muted-foreground line-through" : ""
  );
  const detailsInline = details.map((detail) => (
    <InlineDetail key={detailKey(detail)} {...detail} />
  ));

  if (minutes < 30) {
    return (
      <div className="@container flex h-full min-w-0">
        {/* One visible line: the time wraps onto a hidden second line when
            it doesn't fit beside the whole title, so the title wins. Not
            while it's dragged: then the time is what matters. */}
        <div
          className={cn(
            "flex h-4 min-w-0 flex-1 flex-wrap items-center gap-x-1.5 overflow-hidden in-data-dragged:flex-nowrap",
            isCovered ? "sticky top-1 mt-px self-start" : "self-center"
          )}
        >
          <span
            className={cn(
              titleClass,
              "max-w-full truncate @max-[5.5rem]/task:pl-5"
            )}
          >
            {title}
          </span>
          <span className={cn("shrink-0 tabular-nums", META)}>
            {formatTime(shownStart ?? start)}
          </span>
          <span className={cn("contents in-data-dragged:hidden", META)}>
            {detailsInline}
          </span>
        </div>
      </div>
    );
  }

  const isTall = minutes >= 60;
  const timeRange = formatTimeRange(shownStart ?? start, shownEnd ?? end);
  // From 45 minutes (60px) a two-line title still leaves room for the time.
  const hasTwoTitleLines = minutes >= 45;
  const detailRows = details.map(({ icon: Icon, label }) => (
    <span
      className="flex min-w-0 items-center gap-1"
      key={detailKey({ icon: Icon, label })}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  ));

  // In a narrow block (side by side on a busy day) the title is what
  // matters: it takes the room under a task's checkbox and hyphenates long
  // words, and the time shortens to the start ("10:25"). The full range is
  // in the editor a click opens.
  return (
    <div className="@container flex h-full min-w-0">
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <span
          className={cn(
            titleClass,
            "sticky top-1 z-1 shrink-0 bg-[var(--block-fill,var(--card))]",
            // Only soft hyphens break words (manual: the dictionary would
            // split ordinary words like "re-view"). A word that still can't
            // fit breaks anywhere rather than being clipped.
            "[overflow-wrap:break-word] hyphens-manual",
            // The narrowest has no room beside a task's checkbox: under it,
            // where two lines fit (30 minutes, 45 with larger text).
            "@max-[5.5rem]/task:indent-5",
            "[@container_task_(max-width:4rem)_and_(min-height:1.6rem)]:pt-4 [@container_task_(max-width:4rem)_and_(min-height:1.6rem)]:indent-0",
            titleClampClass(isTall, hasTwoTitleLines)
          )}
        >
          {/* Wide: words move down whole. Narrow: long words break with a
              hyphen. Narrowest (about four letters a line, where hyphens
              read as "Roa-d-…" and a clamped second line loses its
              ellipsis): one line, cut with an ellipsis ("Revi…"). */}
          <span className="@max-[5.5rem]:hidden">{title}</span>
          <span className="hidden @max-[5.5rem]:inline @max-[4rem]:hidden">
            {withSoftHyphens(title)}
          </span>
          <span className="hidden truncate @max-[4rem]:block">{title}</span>
        </span>
        {/* The time comes first: details that don't fit beside it wrap
            onto a hidden second line. A tall block has room to wrap the range
            at its dash ("11:00 AM –" / "12:15 PM") instead of cutting it. */}
        <span
          className={cn(
            "flex min-w-0 shrink-0 flex-wrap items-center gap-x-1.5 tabular-nums @max-[5.5rem]:hidden",
            isTall ? null : "h-[14px] overflow-hidden",
            META
          )}
        >
          {isTall ? (
            <TimeRangeWrapping range={timeRange} />
          ) : (
            // Tighter, a dragged task's "11:45 AM – 12:15 PM" fits a full week.
            <span className="max-w-full truncate in-data-dragged:@max-[6.7rem]:tracking-tighter">
              {timeRange}
            </span>
          )}
          {isTall ? null : detailsInline}
        </span>
        {/* A narrow block's start time, once there's room under the title
            ("10:25"; the hour labels give AM or PM). */}
        {hasTwoTitleLines ? (
          <span
            className={cn(
              "hidden shrink-0 truncate tabular-nums @max-[5.5rem]:block",
              META
            )}
          >
            {formatClockTime(shownStart ?? start)}
          </span>
        ) : null}
        {/* The rest of the block: a tall block's detail rows, then the
            description. Cut to whole 14px lines (META's line height), so a
            row or line that doesn't fit is left out rather than shown in
            half. A later item drawn over the block would hide the
            description. */}
        {isTall || description ? (
          <span className="[container-type:size] min-h-0 flex-1 @max-[5.5rem]:hidden">
            <span
              className={cn(
                "flex max-h-[round(down,100cqh,14px)] min-w-0 flex-col overflow-hidden",
                META
              )}
            >
              {isTall ? detailRows : null}
              {description && !isCovered ? (
                <span className="[overflow-wrap:anywhere] whitespace-pre-line">
                  {description}
                </span>
              ) : null}
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** A time range that wraps whole at its dash, each end kept on one line. */
function TimeRangeWrapping({ range }: { range: string }) {
  const [from, to] = range.split(" – ");
  if (!to) {
    return <span className="max-w-full truncate">{range}</span>;
  }
  return (
    <span className="flex min-w-0 flex-wrap gap-x-1">
      <span className="whitespace-nowrap">{from} –</span>
      <span className="whitespace-nowrap">{to}</span>
    </span>
  );
}
