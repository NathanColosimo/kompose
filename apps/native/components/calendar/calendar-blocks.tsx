import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { EventReply } from "@kompose/state/google-event-guests";
import { extractMeetingLink } from "@kompose/state/meeting";
import {
  formatClockRange,
  formatClockTime,
  formatTimeRange,
  formatZoned,
} from "@kompose/state/temporal-utils";
import * as Haptics from "expo-haptics";
import type { LucideIcon } from "lucide-react-native";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Video,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { createContext, use, useEffect, useRef, useState } from "react";
import type { GestureResponderEvent, TextLayoutEvent } from "react-native";
import { Pressable, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  cubicBezier,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Temporal } from "temporal-polyfill";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { mixColor } from "@/lib/color-mix";
import { useColorScheme } from "@/lib/color-scheme-context";
import { HOVER, useIsWorkspace } from "@/lib/layout";
import { THEME } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { BlockMenuHandle, BlockMenuItem } from "@/modules/key-commands";
import { BlockMenu } from "@/modules/key-commands";
import { ALL_DAY_BAR_PT } from "./all-day-bars";
import type { BlockChange, BlockEdge } from "./block-drag";
import { changedTimes, isUnchanged } from "./block-drag";
import {
  breakable,
  cutTitle,
  fitBlockRest,
  hyphenated,
  leavesScrap,
  lineBottoms,
  TIME_PT,
  titleWords,
  wholeLinesHeight,
  wholeWordsThatFit,
} from "./block-fit";
import type { Carry } from "./carry";
import { useCarryGesture } from "./carry";
import type { Grab } from "./drag-session";
import { useGridDrag } from "./drag-session";
import type { TitleSpot } from "./slot-placement";
import { dropLabelAbove } from "./slot-placement";
import { GridScrollTopContext } from "./time-grid";
import type { Span } from "./title-pin";
import { pinnedTextRoom, pinnedTextTop } from "./title-pin";

/**
 * The calendar's grid text (blocks, day headers, the time gutter) grows
 * with the system text size up to this, and its fixed rows grow with it:
 * a block's height is its time, and the gutter and columns have fixed
 * widths, so the text can't grow without limit.
 */
export const MAX_CALENDAR_TEXT_SCALE = 1.5;

/** How much the grid's text has grown with the system text size (capped). */
export function useCalendarTextScale(): number {
  return Math.min(useWindowDimensions().fontScale, MAX_CALENDAR_TEXT_SCALE);
}

/** The grid's hour height until a pinch changes it, where a minute is a point. */
const DEFAULT_HOUR_PT = 60;
/** A block is drawn at least this tall, so one line of text fits. */
const MIN_DRAWN_PT = 15;

/**
 * A block is drawn at least this many minutes long: one slot, the same as
 * web, so back-to-back 15-minute blocks sit side by side in time rather
 * than overlapping; more where the grid is pinched so short that a slot is
 * under `MIN_DRAWN_PT`. The collision layout measures what covers a block
 * against this drawn length too.
 */
export function minDrawnMinutes(hourHeight: number): number {
  return Math.max(15, (MIN_DRAWN_PT * DEFAULT_HOUR_PT) / hourHeight);
}

/**
 * A block's drawn length, and the part of it a later block leaves in view
 * (`ItemLayout.uncoveredMinutes`, measured against the drawn length), both
 * in points. The text's cut-offs below call them minutes: they are written
 * for the default hour height, where a minute is a point.
 */
function shownMinutes(
  minutes: number,
  { hourHeight, minHeight = 0, uncoveredMinutes }: CardFit
) {
  const pointsPerMinute = hourHeight / DEFAULT_HOUR_PT;
  const timed =
    Math.max(minutes, minDrawnMinutes(hourHeight)) * pointsPerMinute;
  const uncovered =
    uncoveredMinutes === undefined
      ? timed
      : Math.min(timed, uncoveredMinutes * pointsPerMinute);
  // A short block drawn taller than its time has that room for its text.
  const drawn = Math.max(timed, minHeight);
  return { drawn, text: uncovered < timed ? uncovered : drawn };
}

/** Blocks shorter than this show only their title, on one line. */
const TITLE_ONLY_MINUTES = 45;
/** Blocks at least this long also list their details. */
const DETAILS_MINUTES = 60;
/**
 * Points around a block's text: the gap below it, its ring, border and
 * vertical padding.
 */
const BLOCK_CHROME_PT = 13;

/**
 * The block length that holds `linesPt` of text (at the default size) once
 * the text has grown by `scale`, never less than `atDefault`: at 60pt an
 * hour, minutes are points.
 */
function minutesFor(atDefault: number, linesPt: number, scale: number) {
  return Math.max(atDefault, linesPt * scale + BLOCK_CHROME_PT);
}

/** Blocks shorter than this center one line with no vertical padding. */
const COMPACT_MINUTES = 30;

/**
 * A block's text at `size` points on a `line`-point line, grown by `scale`.
 * `scale` already holds the system text size, so these texts turn the
 * system's own scaling off.
 */
function blockType(size: number, line: number, scale: number) {
  return { fontSize: size * scale, lineHeight: line * scale };
}

export interface BlockDetail {
  icon: LucideIcon;
  label: string;
  /**
   * Show only with the whole label: the icon alone says nothing (a due
   * date's icon without its date).
   */
  needsLabel?: boolean;
  /** A value kept beside the title or time in short blocks, such as strain. */
  short?: string;
}

/** Title, time, and details as one sentence for VoiceOver. */
export function describeBlock(
  title: string,
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  details: BlockDetail[] = []
): string {
  return [
    title,
    formatTimeRange(start, end),
    ...details.map((d) => d.label),
  ].join(", ");
}

/** The meeting provider, or else the place, for an event's detail line. */
export function eventDetails(event: GoogleEvent): BlockDetail[] {
  const meeting = extractMeetingLink(event);
  if (meeting) {
    return [{ icon: Video, label: meeting.label }];
  }
  const place = event.location?.trim();
  return place ? [{ icon: MapPin, label: place }] : [];
}

/** What sets how much of a card's text fits it. */
interface CardFit {
  /**
   * For a long block: its stretches that nothing is drawn over, which its
   * text is pinned in while its top is scrolled away. See `PinnedText`.
   */
  clearSpans?: Span[];
  /** The grid's hour height in points. */
  hourHeight: number;
  /**
   * Where the block's group starts, in points, when it sits beside the
   * blocks under it (`besideIndents`); else it is indented by `stackDepth`.
   */
  indent?: number;
  /** The least it is drawn tall, however short its time; see `minBlockHeight`. */
  minHeight?: number;
  /**
   * Minutes before a later item is drawn over this one (ItemLayout); the
   * text fits that part, top-aligned, so it isn't cut off mid-line.
   */
  uncoveredMinutes?: number;
}

interface BlockPosition extends CardFit {
  /** Width of the day's block area in points, less the create strip. */
  areaWidth: number;
  columnIndex?: number;
  columnSpan?: number;
  height: number;
  /** How far past its top and bottom a short block takes touches. */
  hitSlop?: { bottom: number; top: number };
  /** Indent level from the collision layout; see ItemLayout.stackDepth. */
  stackDepth?: number;
  top: number;
  totalColumns?: number;
  zIndex?: number;
}

/** Points per indent level, so the items underneath keep an edge in view. */
const STACK_INDENT_PT = 8;
/** Deeper levels stop indenting, so a block never gets too narrow to read. */
const MAX_STACK_INDENT_LEVELS = 3;

/** How far a block at `stackDepth` is indented, in points. */
export function stackIndent(stackDepth: number): number {
  return Math.min(stackDepth, MAX_STACK_INDENT_LEVELS) * STACK_INDENT_PT;
}

/**
 * Shared collision layout (packages/state/src/collision-utils.ts) in points:
 * indent by the level, then split the rest into the group's columns.
 */
export function positionStyle({
  areaWidth,
  columnIndex = 0,
  columnSpan = 1,
  height,
  indent: besideIndent,
  stackDepth = 0,
  top,
  totalColumns = 1,
  zIndex = 1,
}: BlockPosition) {
  const indent = besideIndent ?? stackIndent(stackDepth);
  const rest = Math.max(areaWidth - indent, 0);
  return {
    height,
    left: indent + (rest * columnIndex) / totalColumns,
    top,
    width: (rest * columnSpan) / totalColumns,
    zIndex,
  };
}

interface BlockTextProps {
  /** Free text under everything else, in whatever whole lines are left. */
  description?: string | null;
  details?: BlockDetail[];
  end: Temporal.ZonedDateTime;
  /** Visible minutes, which set how much text fits. */
  minutes: number;
  /**
   * Points the text has when the block's height bounds it to one line (a
   * compact block, or a strip left above a later one); see `textRoom`.
   */
  room?: number;
  start: Temporal.ZonedDateTime;
  struck?: boolean;
  /** Fit the title on one 12pt line, for a thin block or strip. */
  tight?: boolean;
  title: string;
  /** The block's width, which sets how its text is laid out; see `blockWidths`. */
  width: number;
}

/**
 * A block, or the strip of one left above a cover, showing fewer minutes
 * than this is too thin for a 14pt line plus padding (at 60pt an hour, 15
 * minutes is 15pt), so its title drops the padding and sits on a 12pt line.
 */
const TIGHT_MINUTES = 20;

/** Points the block's ring and border take on each side. */
const BLOCK_FRAME_PT = 2;

/** The top padding of a compact strip left above a later block (pt-0.5). */
const COVERED_PAD_PT = 2;

/**
 * Points a compact block has for its one line of text: a strip left above
 * a later block shows its visible minutes (minutes are points) less its
 * ring, border and top padding; an uncovered one is centered in its
 * height less its frame on both sides. Undefined for a taller block, whose
 * padding and line cut-offs (`minutesFor`) leave room to spare.
 */
function textRoom(
  textMinutes: number,
  minutes: number,
  height: number
): number | undefined {
  if (textMinutes >= COMPACT_MINUTES) {
    return;
  }
  if (textMinutes < minutes) {
    const pad = isTight(textMinutes) ? 0 : COVERED_PAD_PT;
    return textMinutes - BLOCK_FRAME_PT - pad;
  }
  return height - 2 * BLOCK_FRAME_PT;
}

/** Whether a block's visible strip needs the tight title line. */
function isTight(textMinutes: number) {
  return textMinutes < TIGHT_MINUTES;
}

/**
 * Narrower than this (side by side on a busy day), a block shows its title
 * in place of the time. There's no hover on a phone, so the title matters
 * most.
 */
const NARROW_BLOCK_PT = 72;

/**
 * Narrower than this, a block in the workspace keeps its title's words
 * whole and cuts a first word too long for a line with an ellipsis
 * ("Refac…") rather than breaking it with hyphens: about four letters a
 * line read as fragments ("Refac- / tor / calen- / dar"). The web's
 * narrowest blocks (4rem) cut their title the same way.
 */
const RUN_ON_MIN_PT = 64;

/**
 * Narrower than this, times drop AM/PM (the 3-day view on a phone). In the
 * workspace every block short of a wide one drops them, so a week's blocks
 * read alike side by side; the hour labels beside them say which half.
 */
const CLOCK_TIME_BLOCK_PT = 120;

/**
 * A block at least this wide (one with the 1-day view's column to itself)
 * sets its text larger: the default sizes are for a 3-day column, and read
 * small in a block three times as wide.
 */
const WIDE_BLOCK_PT = 200;
/**
 * As large as still shows the time in a 45-minute block (`minutesFor`). An
 * hour-long block then lists its details beside the time, where a wide
 * block has the room, rather than on rows of their own. Every block of a
 * wide day in the workspace takes it too (`LargeBlockType`).
 */
const WIDE_TYPE_SCALE = 1.15;

/**
 * In the workspace, a day at least this wide (a 13-inch iPad's week) sets
 * its blocks' text a size larger (13 pt titles, as on the web): the phone's
 * sizes read small there beside the sidebar's rows. A narrower day (an iPad
 * mini's week) keeps the phone's sizes, which fit it.
 */
const LARGE_TYPE_DAY_PT = 120;

const LargeBlockTypeContext = createContext(false);

/** Sets the type size of the blocks of a day `dayWidth` wide. */
export function LargeBlockType({
  children,
  dayWidth,
}: {
  children: ReactNode;
  dayWidth: number;
}) {
  const large = useIsWorkspace() && dayWidth >= LARGE_TYPE_DAY_PT;
  return (
    <LargeBlockTypeContext value={large}>{children}</LargeBlockTypeContext>
  );
}

/** The widths that set how a block's text is laid out. */
function blockWidths(width: number, isWorkspace = false) {
  return {
    /** Times without AM and PM (see `CLOCK_TIME_BLOCK_PT`). */
    clockTime: width < (isWorkspace ? WIDE_BLOCK_PT : CLOCK_TIME_BLOCK_PT),
    narrow: width < NARROW_BLOCK_PT,
    /** A title's long first word runs on over its lines (`RUN_ON_MIN_PT`). */
    runsOn: isWorkspace && width >= RUN_ON_MIN_PT,
    wide: width >= WIDE_BLOCK_PT,
  };
}

/**
 * Title lines that fit a block taller than one line: the title wraps onto
 * as many as the block holds before it is cut, and the time and details
 * under it take what is left. A narrow block drops its time line and
 * padding and sets the title on 12pt lines, as many as its visible minutes
 * hold (60pt an hour, less 6pt: the 1pt gap below it, its ring, border,
 * and 1pt top padding).
 */
function titleLines(minutes: number, narrow: boolean, scale: number): number {
  const lines = narrow
    ? (minutes - NARROW_CHROME_PT) / (12 * scale)
    : (minutes - BLOCK_CHROME_PT) / (14 * scale);
  return Math.max(1, Math.floor(lines));
}

/**
 * A narrow block's room around its lines: the 1pt gap below it, its ring,
 * border, and 1pt top padding (see `titleLines`).
 */
const NARROW_CHROME_PT = 6;

/**
 * The lines a narrow block in the workspace writes its time on under its
 * title, as its height leaves them: none, its start ("7:15", with its end
 * beside it where that fits), or its end on a line of its own too. Tall and
 * narrow, a six-hour flight showed no time, then its start alone.
 */
function narrowTimeLineCount({
  minutes,
  narrowInWorkspace,
  scale,
  titlePt,
}: {
  minutes: number;
  narrowInWorkspace: boolean;
  scale: number;
  /** The title's lines, in points before `scale`. */
  titlePt: number;
}): number {
  if (!narrowInWorkspace) {
    return 0;
  }
  const lines = ((minutes - NARROW_CHROME_PT) / scale - titlePt) / TIME_PT;
  return Math.max(0, Math.min(2, Math.floor(lines)));
}

/** Room for a hyphen at the end of a run-on title's line (10pt type). */
const HYPHEN_PT = 4;

/** The title's line: 12pt in a thin or narrow block, 14pt otherwise. */
function titleLinePt(tight: boolean, narrow: boolean) {
  return tight || narrow ? 12 : 14;
}

/**
 * A block's title: one line in a short block, as many as fit otherwise.
 * It keeps its words whole. Left to itself iOS cuts the last line in the
 * middle of a word, and breaks a word too long for a line across two. So
 * the title is laid out with one line more than it may take, the extra one
 * out of sight, and loses words from its end until what is left fits
 * (`wholeWordsThatFit`), ending in an ellipsis after a whole word. When
 * even the first word is too long for a line, iOS cuts that word on one
 * line; in the workspace (`wrapsLongWord`, a block at least
 * `RUN_ON_MIN_PT` wide) the title runs on over the lines the block has, the
 * word broken where the line ends, as Apple's Calendar does, where English
 * hyphenates it, or is cut after a whole word where it can't break there
 * (`leavesScrap`). In the workspace, too, a title whole words would cut to
 * its first word is cut at a letter ("Call landl…", not "Call…"), so more
 * of it reads (`cutsAtLetter`).
 */
function BlockTitle({
  cutsAtLetter,
  maxLines,
  narrow,
  oneLine,
  onLines,
  scale,
  struck,
  tight,
  title,
  wrapsLongWord,
}: {
  /** Cut at a letter, not after its first word (the workspace's). */
  cutsAtLetter: boolean;
  maxLines: number;
  narrow: boolean;
  oneLine: boolean;
  /** The lines the title takes, for fitting what goes under it. */
  onLines?: (lines: number) => void;
  scale: number;
  struck: boolean;
  tight: boolean;
  title: string;
  wrapsLongWord: boolean;
}) {
  const words = titleWords(title);
  // How many of its words are drawn: none when the first doesn't fit.
  const [kept, setKept] = useState(words.length);
  // Whether a first word too long for a line runs on over the lines, or
  // is cut on one where it can't break as English does (`leavesScrap`).
  const [runsOn, setRunsOn] = useState(wrapsLongWord);
  const cutAtLetter = cutsAtLetter && kept === 1 && words.length > 1;
  // Run on, its words break where English hyphenates them (`breakable`),
  // then it is drawn again on the lines iOS laid it out on, hyphenated
  // where one ends inside a word (`hyphenated`). Laid out first a hyphen's
  // width narrower, so each line has room for its hyphen.
  const runOnTitle = wrapsLongWord ? breakable(title) : title;
  const [hyphenatedTitle, setHyphenatedTitle] = useState<string>();
  const isRunOn = kept === 0 && runsOn;
  const linePt = titleLinePt(tight, narrow);
  if (
    cutsAtLetter &&
    kept === 0 &&
    !runsOn &&
    maxLines > 1 &&
    words.length > 1
  ) {
    return (
      <WordLines
        linePt={linePt}
        maxLines={maxLines}
        narrow={narrow}
        onLines={onLines}
        scale={scale}
        struck={struck}
        words={words}
      />
    );
  }
  function titleText() {
    if (isRunOn) {
      return hyphenatedTitle ?? runOnTitle;
    }
    return kept < words.length && !cutAtLetter ? cutTitle(words, kept) : title;
  }
  return (
    <View
      className={oneLine ? "max-w-full" : "shrink"}
      // `scroll` clips as `hidden` does, and Yoga then lays the text out
      // at its own height: under `hidden` the text gets only the lines
      // that fit here, and the extra line never shows up.
      style={{ maxHeight: maxLines * linePt * scale, overflow: "scroll" }}
    >
      <Text
        allowFontScaling={false}
        className={`font-sans-medium text-foreground ${struck ? "line-through" : ""}`}
        numberOfLines={
          cutAtLetter ? maxLines : titleLineLimit(kept, maxLines, runsOn)
        }
        onTextLayout={
          kept === 0
            ? wrappedLines({
                maxLines,
                onLines,
                onRunOn: hyphenatedTitle
                  ? undefined
                  : (lines) => setHyphenatedTitle(hyphenated(lines, title)),
                onScrap: () => setRunsOn(false),
                runsOn,
              })
            : (event) => {
                const lines = event.nativeEvent.lines.map((line) => line.text);
                if (cutAtLetter) {
                  onLines?.(Math.min(lines.length, maxLines));
                  return;
                }
                const fit = wholeWordsThatFit(lines, maxLines);
                if (fit === null) {
                  onLines?.(lines.length);
                  return;
                }
                // The ellipsis can push the last word kept off its line.
                const next = Math.min(fit, kept - 1);
                setKept(next);
                // iOS reports a layout only when its lines change, so a
                // run-on title with no place to break a word is read from
                // these lines, the same; one with places is laid out again.
                if (
                  next === 0 &&
                  runsOn &&
                  runOnTitle === title &&
                  leavesScrap(lines.slice(0, maxLines))
                ) {
                  setRunsOn(false);
                }
                if (next === 0) {
                  onLines?.(1);
                }
              }
        }
        // A narrow block's smaller title keeps short words ("Lunch",
        // "Dentist") whole on a line.
        style={[
          blockType(narrow ? 10 : 11, linePt, scale),
          isRunOn && !hyphenatedTitle
            ? { paddingRight: HYPHEN_PT * scale }
            : null,
        ]}
      >
        {titleText()}
      </Text>
    </View>
  );
}

/**
 * A title whose first word is too long for a line, in a workspace block
 * with room for more than one: a word on each line, each cut with an ellipsis where
 * it is too long ("Refa… / cale… / grid"), the last line taking the words
 * left. Cut to its first word on one line, the rest of it didn't show.
 */
function WordLines({
  linePt,
  maxLines,
  narrow,
  onLines,
  scale,
  struck,
  words,
}: {
  linePt: number;
  maxLines: number;
  narrow: boolean;
  onLines?: (lines: number) => void;
  scale: number;
  struck: boolean;
  words: string[];
}) {
  const count = Math.min(words.length, maxLines);
  useEffect(() => onLines?.(count), [count, onLines]);
  return (
    <View className="shrink">
      {words.slice(0, count).map((word, at) => (
        <Text
          allowFontScaling={false}
          className={`font-sans-medium text-foreground ${struck ? "line-through" : ""}`}
          // biome-ignore lint/suspicious/noArrayIndexKey: a line's place is its identity.
          key={at}
          numberOfLines={1}
          style={blockType(narrow ? 10 : 11, linePt, scale)}
        >
          {at === count - 1 ? words.slice(at).join(" ") : word}
        </Text>
      ))}
    </View>
  );
}

/**
 * The lines a title is laid out on: one more than it may take, the extra
 * out of sight, while whole words are fitted; once none fits, one, or in
 * the workspace all it may take, ending in an ellipsis.
 */
function titleLineLimit(kept: number, maxLines: number, wraps: boolean) {
  if (kept > 0) {
    return maxLines + 1;
  }
  return wraps ? maxLines : 1;
}

/**
 * Reports the lines a title running on over its lines takes, or that it
 * broke a word where English doesn't (`onScrap`), to be cut instead.
 */
function wrappedLines({
  maxLines,
  onLines,
  onRunOn,
  onScrap,
  runsOn,
}: {
  maxLines: number;
  onLines?: (lines: number) => void;
  /** The lines of a title that runs on, read once. */
  onRunOn?: (lines: string[]) => void;
  onScrap: () => void;
  runsOn: boolean;
}) {
  if (!runsOn) {
    return;
  }
  return (event: TextLayoutEvent) => {
    const lines = event.nativeEvent.lines.map((line) => line.text);
    if (leavesScrap(lines)) {
      onScrap();
      onLines?.(1);
      return;
    }
    onLines?.(Math.min(lines.length, maxLines));
    onRunOn?.(lines);
  };
}

/**
 * A narrow block at least this wide (in points before its text's scale)
 * writes AM and PM on the time's own lines across noon ("7:15 AM",
 * "1:35 PM"): "7:15", "– 1:35" read as an evening. Narrower (an iPad mini's
 * week), "7:15 AM" was cut to "7:15…", and it writes "7:15a", "– 1:35p".
 */
const STACKED_PERIODS_MIN_PT = 50;

/** A block's width before its text's scale, where its time has its own lines. */
function ownLinesWidth(fits: boolean, width: number, scale: number) {
  return fits && width / scale;
}

/**
 * A block's time. In the workspace a range across noon keeps its AM and PM
 * ("7:15 AM – 1:35 PM"), as on the web, as two parts: the end drops out
 * where it doesn't fit beside the start, so the start always shows. An
 * overnight range keeps AM/PM (and dates when it needs them). On a narrow
 * block's own lines (`stackedWidth`, the block's width) it is the two
 * clock times, or across noon where they fit (`STACKED_PERIODS_MIN_PT`) the
 * two times with AM and PM, the dash making way for the PM.
 */
function blockTimeText(
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  clockTime: boolean,
  isWorkspace: boolean,
  stackedWidth: number | false
): { end?: string; start: string } {
  const sameDay = start.toPlainDate().equals(end.toPlainDate());
  const onOwnLines = stackedWidth !== false;
  const acrossNoon =
    isWorkspace &&
    sameDay &&
    start.hour < 12 !== end.hour < 12 &&
    (!onOwnLines || stackedWidth >= STACKED_PERIODS_MIN_PT);
  if (onOwnLines && sameDay && !acrossNoon) {
    // Across noon in the workspace, "a" and "p" where AM and PM don't fit,
    // so "7:15a", "– 1:35p" doesn't read as an evening.
    const short =
      isWorkspace && start.hour < 12 !== end.hour < 12
        ? (time: Temporal.ZonedDateTime) => (time.hour < 12 ? "a" : "p")
        : () => "";
    return {
      end: `– ${formatClockTime(end)}${short(end)}`,
      start: `${formatClockTime(start)}${short(start)}`,
    };
  }
  if (acrossNoon) {
    const [first, rest] = formatTimeRange(start, end).split(" – ");
    return { end: onOwnLines ? rest : `– ${rest}`, start: `${first}` };
  }
  return {
    start:
      clockTime && sameDay
        ? formatClockRange(start, end)
        : formatTimeRange(start, end),
  };
}

/**
 * The time line: the time first, and values that don't fit beside it drop
 * out (onto a hidden second line), a range's end with them.
 */
function BlockTimeRow({
  children,
  meta,
  onEndWrapped,
  scale,
  stacked,
  time,
}: {
  children: ReactNode;
  meta: string;
  /** The range's end went onto the hidden second line. */
  onEndWrapped?: () => void;
  scale: number;
  /** The end on a line of its own, under the start. */
  stacked: boolean;
  time: { end?: string; start: string };
}) {
  const type = blockType(10, 13, scale);
  if (stacked) {
    return (
      <View>
        <Text
          allowFontScaling={false}
          className={meta}
          numberOfLines={1}
          style={type}
        >
          {time.start}
        </Text>
        <Text
          allowFontScaling={false}
          className={meta}
          numberOfLines={1}
          style={type}
        >
          {time.end}
        </Text>
      </View>
    );
  }
  return (
    <View
      className="flex-row flex-wrap items-center gap-x-1 overflow-hidden"
      style={{ height: 13 * scale }}
    >
      <Text
        allowFontScaling={false}
        className={`max-w-full ${meta}`}
        numberOfLines={1}
        style={type}
      >
        {time.start}
      </Text>
      {time.end === undefined ? null : (
        // Pulled back to a space's width from the start: the row's gap is
        // wider, and the dash sat further from the start than from the end.
        <Text
          allowFontScaling={false}
          className={meta}
          onLayout={
            onEndWrapped
              ? (event) => {
                  if (event.nativeEvent.layout.y > 4) {
                    onEndWrapped();
                  }
                }
              : undefined
          }
          style={[type, { marginLeft: -1.5 * scale }]}
        >
          {time.end}
        </Text>
      )}
      {children}
    </View>
  );
}

/**
 * A block's details on a line that wraps onto a hidden second line, so
 * whatever doesn't fit drops out whole, in order, leaving no gap. A tag's
 * icon and name are separate items, so the icon stays when only it fits;
 * a detail that needs its label is one item, shown whole or not at all. A
 * detail with a short value (a workout's strain) shows the icon and value.
 */
function inlineDetails(
  details: BlockDetail[],
  meta: string,
  scale: number,
  /** The line they sit on, so they line up with what is beside them. */
  linePt: number
) {
  const label = (text: string) => (
    <Text
      allowFontScaling={false}
      className={meta}
      style={blockType(10, linePt, scale)}
    >
      {text}
    </Text>
  );
  return details.flatMap(({ icon, label: text, needsLabel, short }) => {
    if (short || needsLabel) {
      return [
        <View className="flex-row items-center gap-0.5" key={text}>
          <Icon as={icon} className={meta} size={10 * scale} />
          {label(short ?? text)}
        </View>,
      ];
    }
    return [
      <View key={`${text}-icon`}>
        <Icon as={icon} className={meta} size={10 * scale} />
      </View>,
      <View className="-ml-0.5" key={text}>
        {label(text)}
      </View>,
    ];
  });
}

/**
 * Under the title and time: detail rows, then the description, each in
 * whole lines, as many as `fitBlockRest` found room for.
 */
function BlockRest({
  description,
  descriptionLines,
  details,
  meta,
  scale,
}: {
  description?: string | null;
  descriptionLines: number;
  /** The details that get rows. */
  details: BlockDetail[];
  meta: string;
  scale: number;
}) {
  return (
    <>
      {details.map(({ icon, label }) => (
        <View className="mt-0.5 flex-row items-center gap-1" key={label}>
          <Icon as={icon} className={meta} size={10 * scale} />
          <Text
            allowFontScaling={false}
            className={`flex-1 ${meta}`}
            numberOfLines={1}
            style={blockType(10, 13, scale)}
          >
            {label}
          </Text>
        </View>
      ))}
      {description && descriptionLines > 0 ? (
        <Text
          allowFontScaling={false}
          className={`mt-0.5 ${meta}`}
          numberOfLines={descriptionLines}
          style={blockType(10, 13, scale)}
        >
          {description}
        </Text>
      ) : null}
    </>
  );
}

/**
 * A block's time lines. A narrow block's are `narrowLines`. Another's is
 * one line under its title where it `fits`, and a range's end that didn't
 * fit beside its start goes on a second ("10 AM / – 12 PM") where the block
 * has `roomForEnd`, rather than being left out. That is found once the
 * time's row is laid out, for that row (`key`).
 */
function useTimeLines({
  fits,
  hasEnd,
  key,
  narrowLines,
  roomForEnd,
}: {
  fits: boolean;
  hasEnd: boolean;
  key: string;
  narrowLines: number;
  roomForEnd: boolean;
}) {
  const [wrappedFor, setWrappedFor] = useState<string | null>(null);
  const canWrap = fits && roomForEnd;
  const endOwnLine = canWrap && wrappedFor === key;
  const rowLines = endOwnLine ? 2 : 1;
  return {
    count: Math.max(fits ? rowLines : 0, narrowLines),
    onEndWrapped: canWrap ? () => setWrappedFor(key) : undefined,
    rowLines,
    stacked: hasEnd && (narrowLines === 2 || endOwnLine),
  };
}

/**
 * Whether a block is short, keeping one line for its title, time and
 * details, and how many lines its title may take. Short blocks keep one
 * line unless narrow: then the title takes the lines (`titleLines`) and the
 * time is left out. In the workspace a block with room for a title line
 * and its time keeps a line for the time, as the web does: a task's title,
 * narrower beside its checkbox, took every line, and the time went where an
 * event's showed; an hour-long block's two-line title left no time.
 */
function titleRoom({
  isWorkspace,
  minutes,
  narrow,
  scale,
}: {
  isWorkspace: boolean;
  minutes: number;
  narrow: boolean;
  scale: number;
}) {
  if (!narrow && minutes < minutesFor(TITLE_ONLY_MINUTES, 14 + 13, scale)) {
    return { isShort: true, maxTitleLines: 1 };
  }
  const linesBesideTime = Math.floor(
    (minutes - BLOCK_CHROME_PT - TIME_PT * scale) / (14 * scale)
  );
  return {
    isShort: false,
    maxTitleLines:
      isWorkspace && !narrow && linesBesideTime >= 1
        ? linesBesideTime
        : titleLines(minutes, narrow, scale),
  };
}

/**
 * Title, then the time once there's room, then details on long blocks, and
 * a task's description in the whole lines left.
 */
function BlockText({
  description,
  details = [],
  end,
  minutes,
  room,
  start,
  struck = false,
  tight = false,
  title,
  width,
}: BlockTextProps) {
  const isWorkspace = useIsWorkspace();
  const { clockTime, narrow, runsOn, wide } = blockWidths(width, isWorkspace);
  const largeType = use(LargeBlockTypeContext);
  // Secondary text at AA contrast on every Google color in both themes.
  const { isDarkColorScheme } = useColorScheme();
  const meta = isDarkColorScheme ? "text-foreground/70" : "text-foreground/80";
  const calendarScale = Math.min(
    useCalendarTextScale() * (wide || largeType ? WIDE_TYPE_SCALE : 1),
    MAX_CALENDAR_TEXT_SCALE
  );
  // A block whose height bounds it to one line grows that line only as far
  // as its room, so the line is never clipped or covered.
  const line = titleLinePt(tight, narrow);
  const scale = Math.min(
    calendarScale,
    Math.max(1, (room ?? Number.POSITIVE_INFINITY) / line)
  );
  const { isShort, maxTitleLines } = titleRoom({
    isWorkspace,
    minutes,
    narrow,
    scale,
  });
  // Until the title is laid out, assume it takes its lines up to three,
  // which few titles pass, so the time under it rarely shows a frame late.
  const [titleLineCount, setTitleLineCount] = useState(
    Math.min(maxTitleLines, 3)
  );
  const titleCount = Math.min(titleLineCount, maxTitleLines);
  const titlePt = titleCount * 14;
  // Under the title's lines: the time line, then a detail line (13pt and a
  // 2pt gap), where there is room for each.
  const fitsRest =
    !(isShort || narrow) &&
    minutes >= minutesFor(TITLE_ONLY_MINUTES, titlePt + 13, scale);
  const narrowTimeLines = narrowTimeLineCount({
    minutes,
    narrowInWorkspace: isWorkspace && narrow,
    scale,
    titlePt: titleCount * line,
  });
  const fitsNarrowTime = narrowTimeLines > 0;
  const time = blockTimeText(
    start,
    end,
    clockTime,
    isWorkspace,
    ownLinesWidth(fitsNarrowTime, width, scale)
  );
  const timeLines = useTimeLines({
    fits: fitsRest,
    hasEnd: time.end !== undefined,
    key: `${width} ${scale} ${time.start} ${time.end}`,
    narrowLines: narrowTimeLines,
    roomForEnd:
      isWorkspace &&
      minutes - BLOCK_CHROME_PT >= (titlePt + 2 * TIME_PT) * scale,
  });
  const showsDetails =
    minutes >= minutesFor(DETAILS_MINUTES, titlePt + 13 + 15, scale);
  // Beside the title they share its line, so nothing sits lower and is cut
  // off by a thin block's edge.
  const inline = inlineDetails(details, meta, scale, isShort ? line : 13);
  const rest = fitBlockRest({
    detailCount: showsDetails ? details.length : 0,
    // What's left under the title and time (minutes are points).
    roomPt:
      minutes -
      BLOCK_CHROME_PT -
      (titlePt + timeLines.rowLines * TIME_PT) * scale,
    scale,
  });
  return (
    <WholeLines
      bottoms={lineBottoms({
        ...rest,
        // Exclusive: a narrow block's time, or another's.
        timeLines: timeLines.count,
        scale,
        titleLinePt: line,
        titleLines: titleCount,
      })}
    >
      {/* Short blocks keep one line: the time and details wrap onto a
          hidden second line when they don't fit beside the whole title. */}
      <View
        className={`flex-row items-center gap-x-1 ${isShort ? "flex-wrap overflow-hidden" : ""}`}
        style={isShort ? { height: line * scale } : undefined}
      >
        <BlockTitle
          cutsAtLetter={isWorkspace}
          // The words that fit are found again for another title or room.
          key={`${title}\n${maxTitleLines}\n${width}\n${scale}`}
          maxLines={maxTitleLines}
          narrow={narrow}
          oneLine={isShort}
          onLines={maxTitleLines > 1 ? setTitleLineCount : undefined}
          scale={scale}
          struck={struck}
          tight={tight}
          title={title}
          wrapsLongWord={runsOn}
        />
        {isShort ? (
          <>
            <Text
              allowFontScaling={false}
              className={meta}
              style={blockType(10, line, scale)}
            >
              {formatZoned(start, { hour: "numeric", minute: "2-digit" })}
            </Text>
            {inline}
          </>
        ) : null}
      </View>
      {fitsRest || fitsNarrowTime ? (
        <BlockTimeRow
          meta={meta}
          onEndWrapped={timeLines.onEndWrapped}
          scale={scale}
          stacked={timeLines.stacked}
          time={time}
        >
          {showsDetails || narrow ? null : inline}
        </BlockTimeRow>
      ) : null}
      {fitsRest ? (
        <BlockRest
          description={description}
          descriptionLines={rest.descriptionLines}
          details={details.slice(0, rest.rows)}
          meta={meta}
          scale={scale}
        />
      ) : null}
    </WholeLines>
  );
}

/** Room a pinned title needs in a clear span: one line and its padding. */
const PINNED_TEXT_PT = 20;

/**
 * For the text of a block whose text is pinned: the room it has where it
 * is (`pinnedTextRoom`), which follows the grid's scroll on the UI thread.
 */
const PinnedRoomContext = createContext<SharedValue<number | null> | null>(
  null
);

/**
 * A block's text. Pinned text has less room than the block it was fitted
 * to, so it is clipped to its whole lines that fit there: the lines at its
 * end go, the title's last, and none shows in part.
 */
function WholeLines({
  bottoms,
  children,
}: {
  /** See `lineBottoms`. */
  bottoms: number[];
  children: ReactNode;
}) {
  const room = use(PinnedRoomContext);
  return room ? (
    <ClippedLines bottoms={bottoms} room={room}>
      {children}
    </ClippedLines>
  ) : (
    <View className="min-w-0 flex-1">{children}</View>
  );
}

function ClippedLines({
  bottoms,
  children,
  room,
}: {
  bottoms: number[];
  children: ReactNode;
  room: SharedValue<number | null>;
}) {
  const style = useAnimatedStyle(() => {
    const pinnedRoom = room.get();
    return {
      maxHeight:
        pinnedRoom === null
          ? UNCLIPPED_PT
          : wholeLinesHeight(pinnedRoom - BLOCK_CHROME_PT, bottoms),
    };
  });
  return (
    <Animated.View className="min-w-0 flex-1 overflow-hidden" style={style}>
      {children}
    </Animated.View>
  );
}

/** Taller than any block: no limit on text in its own place. */
const UNCLIPPED_PT = 10_000;

/**
 * A long block's text, which stays in view while the block's top is
 * scrolled away: it is drawn at the top of the part of the block on screen,
 * or of the next stretch nothing is drawn over (`pinnedTextTop`). The grid's
 * scroll moves it from a worklet on the UI thread, so no block is drawn
 * again. Without `spans` the children are drawn as they are.
 */
function PinnedText({
  children,
  className,
  spans,
  top,
}: {
  children: ReactNode;
  /** Fills the text's place: the text is laid out to fill its parent. */
  className: string;
  spans: Span[] | undefined;
  /** The block's top, in points from midnight. */
  top: number;
}) {
  return spans ? (
    <PinnedTextView className={className} spans={spans} top={top}>
      {children}
    </PinnedTextView>
  ) : (
    children
  );
}

function PinnedTextView({
  children,
  className,
  spans,
  top,
}: {
  children: ReactNode;
  className: string;
  spans: Span[];
  top: number;
}) {
  const scrollTop = use(GridScrollTopContext);
  const pinnedTop = useDerivedValue(() =>
    scrollTop ? pinnedTextTop(scrollTop.get() - top, spans, PINNED_TEXT_PT) : 0
  );
  const room = useDerivedValue(() => pinnedTextRoom(pinnedTop.get(), spans));
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: pinnedTop.get() }],
  }));
  return (
    <Animated.View className={className} style={style}>
      <PinnedRoomContext value={room}>{children}</PinnedRoomContext>
    </Animated.View>
  );
}

/**
 * Surface colors for an event: a tint of its color, with the full color as
 * a bar. An invitation the user hasn't said yes to is drawn as Google
 * Calendar draws it, by `reply`: hollow with an outline until it is
 * answered, the outline dashed for "maybe", and hollow, faint and struck
 * through once declined.
 */
export function useEventSurface(
  color: string | undefined,
  reply?: EventReply | null
) {
  const { isDarkColorScheme } = useColorScheme();
  const theme = isDarkColorScheme ? THEME.dark : THEME.light;
  const base = color ?? theme.foreground;
  const hollow = reply != null && reply !== "accepted";
  const declined = reply === "declined";
  return {
    bar: isDarkColorScheme ? base : mixColor(base, theme.foreground, 0.8),
    border: hollow
      ? mixColor(base, theme.background, declined ? 0.45 : 0.9)
      : mixColor(base, theme.background, isDarkColorScheme ? 0.32 : 0.55),
    dashed: reply === "tentative",
    declined,
    fill: hollow
      ? theme.background
      : mixColor(base, theme.background, isDarkColorScheme ? 0.24 : 0.4),
  };
}

/** Vertical padding: none for one centered line, a little when narrow. */
function blockPadding(compact: boolean, narrow: boolean) {
  if (compact) {
    return "";
  }
  return narrow ? "pt-px" : "py-1";
}

function Surface({
  children,
  compact = false,
  continuesAfter = false,
  continuesBefore = false,
  covered = false,
  narrow = false,
  surface,
  tight = false,
}: {
  children: ReactNode;
  /** Center one line vertically, for short blocks and the all-day row. */
  compact?: boolean;
  /**
   * An all-day bar that goes on past its page: that end is square and
   * open, and a bar that began before it has no colour bar at its start.
   */
  continuesAfter?: boolean;
  continuesBefore?: boolean;
  /** Something is drawn over the block's lower part: keep text at the top. */
  covered?: boolean;
  /** No top padding, for the tight title line. */
  tight?: boolean;
  /** Narrow: less padding, for whole words and more title lines. */
  narrow?: boolean;
  surface: ReturnType<typeof useEventSurface>;
}) {
  return (
    <View
      className={`h-full flex-row overflow-hidden rounded-[5px] ${continuesBefore ? "rounded-l-none border-l-0" : ""} ${continuesAfter ? "rounded-r-none border-r-0" : ""}`}
      style={{
        backgroundColor: surface.fill,
        borderColor: surface.border,
        borderStyle: surface.dashed ? "dashed" : "solid",
        borderWidth: 1,
      }}
    >
      {continuesBefore || surface.declined ? null : (
        <View style={{ backgroundColor: surface.bar, width: 3 }} />
      )}
      <View
        className={`min-w-0 flex-1 ${narrow ? "px-0.5" : "px-1.5"} ${compact && !covered ? "justify-center" : ""} ${compact && covered && !tight ? "pt-0.5" : ""} ${blockPadding(compact, narrow)}`}
      >
        {children}
      </View>
    </View>
  );
}

/** A lifted card's rim on the dark page: the text colour, at 60%. */
export const LIFTED_RIM_DARK = mixColor(
  THEME.dark.foreground,
  THEME.dark.background,
  0.6
);

function selectedOutline(
  selected: boolean,
  lifted: boolean,
  isDarkColorScheme: boolean
) {
  if (selected) {
    return (isDarkColorScheme ? THEME.dark : THEME.light).foreground;
  }
  return lifted && isDarkColorScheme ? LIFTED_RIM_DARK : "transparent";
}

/** The app's ease-out for something that changes on its own. */
const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);

/**
 * A block's card, which looks picked up while the block is lifted: a touch
 * larger, with a soft shadow, eased in and back out with no bounce. It is
 * inside the block, so the steps of a drag, which move the whole block,
 * stay immediate. With Reduce Motion on it keeps the shadow and not the
 * growing. A black shadow can't be seen on the dark page, so there the
 * card also has a light rim.
 */
export function LiftedCard({
  children,
  lifted,
  pointerEvents,
  selected = false,
}: {
  children: ReactNode;
  lifted: boolean;
  pointerEvents?: "none";
  /** Open in the inspector beside the workspace: ringed in the text colour. */
  selected?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const { isDarkColorScheme } = useColorScheme();
  return (
    <Animated.View
      // The card's own shape in the page colour, which the block has under
      // it anyway: iOS draws a shadow from a solid layer cheaply.
      className="bg-background h-full rounded-[5px]"
      pointerEvents={pointerEvents}
      style={{
        // An outline takes no room, so the card doesn't move when it shows.
        outlineColor: selectedOutline(selected, lifted, isDarkColorScheme),
        outlineWidth: selected ? 1.5 : 1,
        shadowColor: "#000",
        shadowOffset: { height: 4, width: 0 },
        shadowOpacity: lifted ? 0.22 : 0,
        shadowRadius: 8,
        transform: [{ scale: lifted && !reducedMotion ? 1.02 : 1 }],
        transitionDuration: 120,
        transitionProperty: ["transform", "shadowOpacity", "outlineColor"],
        transitionTimingFunction: EASE_OUT,
      }}
    >
      {children}
    </Animated.View>
  );
}

/** A lifted block is drawn over every other block in its day. */
const LIFTED_Z_INDEX = 1000;
/** A lifted block lets a little of what is under it show. */
export const LIFTED_OPACITY = 0.9;
/** A lifted block's time tag sits this far above it. */
const DRAG_TIME_TAG_PT = 20;
/** Room for the tag's longest range, "12:45 AM – 12:45 PM", past a narrow block. */
const DRAG_TIME_TAG_WIDTH_PT = 160;
/**
 * A handle takes touches this far into the block from its edge and this far
 * out of it; no further in than a third of a short block, whose body still
 * has to take a hold.
 */
const HANDLE_TOUCH_INSIDE_PT = 12;
const HANDLE_TOUCH_OUTSIDE_PT = 20;
/** How thick a handle's bar is. */
const HANDLE_BAR_PT = 6;

/** A block no handle has been dragged on. */
const NOT_RESIZED = { lengthen: 0, minutes: 0 };

/** A block of the grid, which a drag moves on the UI thread. */
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** What a block needs to be dragged to a new time or length. */
export interface BlockDrag {
  /** What a hold carries; see `Carry`. */
  carry: Omit<Carry, "hours">;
  /**
   * The edges that can be dragged: an item's start on the day it starts
   * and its end on the day it ends, so an overnight item has one each day.
   */
  edges: BlockEdge[];
  /** Minutes from midnight to the block's bottom on its day. */
  endMinutes: number;
  /**
   * Whether this is the lifted block: held, or held and let go where it
   * was. It then shows the time it would have, and a handle on each edge
   * that can be dragged.
   */
  lifted: boolean;
  /**
   * The finger let go: what the drag changed, or null if nothing. A changed
   * block stays drawn as it was dropped until its save draws it there (as a
   * new block: its key has its times). `putBack` is for a change that isn't
   * saved after all.
   */
  onEnd: (change: BlockChange | null, putBack: () => void) => void;
  /** A finger picked the block up, by a hold or by its handle. */
  onHold: () => void;
  /**
   * A task's block let go on the workspace's sidebar: takes the task off
   * the calendar, then calls `settled` once that is saved or failed.
   * Without it, the block can't be let go there.
   */
  onUnschedule?: (settled: () => void) => void;
  /** Its bar while it is carried in the all-day row; see `Grab`. */
  row: Pick<Grab, "row" | "rowDay">;
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
}

/**
 * A hold picks a block up and a drag then carries it (`useCarryGesture`),
 * drawn by the carry layer. Let go where it was, it stays lifted, and a
 * drag on a handle then changes its start or its end, by 15-minute steps,
 * with the block drawn in its own place. This hook returns the gesture for
 * the block's `GestureDetector`, what its handles need, what a handle has
 * changed (null when nothing; kept after a drop until the save redraws the
 * block), and the style that draws it so. A block with no `drag` can't be
 * picked up.
 */
function useBlockDrag(
  drag: BlockDrag | undefined,
  placement: { height: number; left: number; width: number },
  { hourHeight, minHeight = 0 }: CardFit
) {
  const session = useGridDrag();
  const [resized, setResized] = useState<BlockChange | null>(null);
  // While a finger has one of its handles.
  const [handleHeld, setHandleHeld] = useState(false);
  // How far the grid was scrolled at the block's last step.
  const [scrollTop, setScrollTop] = useState(0);
  const taken = {
    endMinutes: drag?.endMinutes ?? 0,
    fromRow: false,
    height: placement.height,
    hours: {
      height: Math.max(placement.height, minHeight),
      left: placement.left,
      width: placement.width,
    },
    minHeight,
    row: drag?.row.row ?? { height: 0, left: 0, top: 0, width: 0 },
    rowDay: drag?.row.rowDay ?? 0,
    startMinutes: drag?.startMinutes ?? 0,
    unschedulable: drag?.onUnschedule !== undefined,
  };
  const carried = useCarryGesture({
    carry: drag && {
      ...drag.carry,
      hours: { height: taken.hours.height, width: placement.width },
      onUnschedule: drag.onUnschedule,
    },
    onEnd: (change, putBack) => drag?.onEnd(change, putBack),
    onHold: () => drag?.onHold(),
    take: (event) => {
      "worklet";
      return {
        block: taken,
        // The left edge of the block's day.
        dayLeft: event.absoluteX - event.x - placement.left,
      };
    },
  });
  // A handle's drop is told to the latest `onEnd`, as a carried block's is.
  const latestDrag = useRef(drag);
  useEffect(() => {
    latestDrag.current = drag;
  });
  const holdHandle = (scrolledTo: number) => {
    session.listen({
      onDrop: (next, canceled) => {
        const dropped = canceled || isUnchanged(next, false) ? null : next;
        setHandleHeld(false);
        setResized(dropped);
        latestDrag.current?.onEnd(dropped, () =>
          session.undo(() => setResized(null))
        );
      },
      onStep: (next, scrolledNow) => {
        Haptics.selectionAsync().catch(() => undefined);
        setResized(next);
        setScrollTop(scrolledNow);
      },
    });
    setHandleHeld(true);
    setScrollTop(scrolledTo);
    drag?.onHold();
  };
  const lifted = drag?.lifted ?? false;
  const { lengthen, minutes } = resized ?? NOT_RESIZED;
  // How far down the block is drawn from its own place, and how tall.
  const movedPt = (minutes * hourHeight) / 60;
  const height = Math.max(
    placement.height + (lengthen * hourHeight) / 60,
    minHeight
  );
  const handles: ResizeHandleProps[] =
    lifted && drag
      ? drag.edges.map((edge) => ({
          blockHeight: height,
          edge,
          onGrab: (at) => {
            "worklet";
            const scrolledTo = session.grab({ ...taken, part: edge }, at);
            if (scrolledTo !== null) {
              scheduleOnRN(holdHandle, scrolledTo);
            }
          },
        }))
      : [];
  return {
    // While a finger has the block or one of its handles.
    held: carried.carried || handleHeld,
    handles,
    height,
    lifted,
    movedPt,
    pan: carried.pan,
    resized,
    scrollTop,
    style: [
      // The session's place for it while a handle is dragged, and from the
      // drop until its save draws it there.
      drag && (lifted || resized)
        ? [
            { opacity: lifted ? LIFTED_OPACITY : 1, zIndex: LIFTED_Z_INDEX },
            session.style,
          ]
        : null,
      // The carry layer draws it meanwhile.
      carried.carried ? { opacity: 0 } : null,
    ],
  };
}

/** A block's menu in the workspace: what it lists, and what each does. */
export interface BlockMenuSpec {
  items: BlockMenuItem[];
  /** Closed with nothing picked, by a tap outside it. */
  onDismiss: () => void;
  onSelect: (id: string) => void;
  /** The block's title, above the items: the menu may cover the block. */
  title: string;
}

/**
 * A block's menu, iOS's menu beside it, with icons: shown while the block is
 * lifted and let go where it was, and on a secondary click.
 */
function LiftedMenu({
  menu,
  shown,
}: {
  menu: BlockMenuSpec | undefined;
  shown: boolean;
}) {
  const ref = useRef<BlockMenuHandle>(null);
  const hasMenu = menu !== undefined;
  useEffect(() => {
    if (!hasMenu) {
      return;
    }
    const menuView = ref.current;
    (shown ? menuView?.present() : menuView?.dismiss())?.catch(() => undefined);
  }, [hasMenu, shown]);
  // From the top of the time tag above the block, so the menu, shown
  // beside or above, leaves the time in view.
  return menu ? (
    <View
      className="absolute right-0 bottom-0 left-0"
      pointerEvents="box-none"
      style={{ top: -DRAG_TIME_TAG_PT }}
    >
      <BlockMenu
        items={menu.items}
        onDismiss={menu.onDismiss}
        onSelect={menu.onSelect}
        ref={ref}
        title={menu.title}
      />
    </View>
  ) : null;
}

/** What an event's card shows, apart from where it is. */
type EventCardProps = CardFit &
  Omit<BlockTextProps, "struck" | "width"> & {
    color: string | undefined;
    /** The card's height, in points. */
    height: number;
    lifted: boolean;
    /** The user's answer, when the event is one they were invited to. */
    reply?: EventReply | null;
    /** Open in the inspector. */
    selected?: boolean;
    /** The card's top, in points from midnight, for its pinned text. */
    top: number;
    /** The card's width, which sets how its text is laid out. */
    width: number;
  };

/**
 * An event's card: its colours and as much of its text as fits. Its block
 * on the grid draws it, and the carry layer while a finger has it.
 */
export function EventCard({
  color,
  details,
  end,
  height,
  lifted,
  minutes,
  reply,
  selected,
  start,
  title,
  top,
  width,
  ...fit
}: EventCardProps) {
  const surface = useEventSurface(color, reply);
  const widths = blockWidths(width);
  const { drawn, text: textMinutes } = shownMinutes(minutes, fit);
  return (
    <LiftedCard lifted={lifted} pointerEvents="none" selected={selected}>
      <Surface
        compact={textMinutes < COMPACT_MINUTES}
        covered={textMinutes < drawn}
        narrow={widths.narrow}
        surface={surface}
        tight={isTight(textMinutes)}
      >
        <PinnedText
          className={`min-w-0 flex-1 ${surface.declined ? "opacity-60" : ""}`}
          spans={fit.clearSpans}
          top={top}
        >
          <BlockText
            details={details}
            end={end}
            minutes={textMinutes}
            room={textRoom(textMinutes, drawn, height)}
            start={start}
            struck={surface.declined}
            tight={isTight(textMinutes)}
            title={title}
            width={width}
          />
        </PinnedText>
      </Surface>
    </LiftedCard>
  );
}

interface EventBlockProps
  extends BlockPosition,
    Omit<EventCardProps, "height" | "lifted" | "top" | "width"> {
  /** Lets a hold pick the event up to move it; without it the block stays put. */
  drag?: BlockDrag;
  /** Its menu, in the workspace. */
  menu?: BlockMenuSpec;
  /** Opens the editor. Without it, taps still don't fall through to the grid. */
  onPress?: () => void;
}

/** A timed Google event, or a workout, on the grid. */
export function EventBlock({
  color,
  details,
  drag,
  end,
  menu,
  minutes,
  onPress,
  reply,
  selected,
  start,
  title,
  ...position
}: EventBlockProps) {
  const placement = positionStyle(position);
  const dragged = useBlockDrag(drag, placement, position);
  // While a handle is dragged, the block reads as it would drop.
  const shown = dragged.resized
    ? changedTimes(start, end, dragged.resized)
    : { end, start };
  return (
    <GestureDetector gesture={dragged.pan}>
      <AnimatedPressable
        accessibilityLabel={describeBlock(title, start, end, details)}
        accessibilityRole={onPress ? "button" : undefined}
        // The background ring keeps whatever is underneath from showing
        // through the gap between side-by-side blocks.
        className={`bg-background absolute rounded-md p-px ${onPress ? "active:opacity-80" : ""}`}
        hitSlop={position.hitSlop}
        onPress={(event) => {
          event.stopPropagation();
          onPress?.();
        }}
        onTouchStart={dragged.lifted ? keepLifted : undefined}
        style={[HOVER, placement, { height: dragged.height }, dragged.style]}
      >
        <LiftedMenu menu={menu} shown={dragged.lifted && !dragged.held} />
        <EventCard
          clearSpans={position.clearSpans}
          color={color}
          details={details}
          end={shown.end}
          height={dragged.height}
          hourHeight={position.hourHeight}
          lifted={dragged.lifted}
          minHeight={position.minHeight}
          minutes={minutes + (dragged.resized?.lengthen ?? 0)}
          reply={reply}
          selected={selected}
          start={shown.start}
          title={title}
          top={position.top + dragged.movedPt}
          uncoveredMinutes={position.uncoveredMinutes}
          width={placement.width}
        />
        {dragged.lifted && drag ? (
          <LiftedParts
            blockHeight={dragged.height}
            handles={dragged.handles}
            label={formatTimeRange(shown.start, shown.end)}
            visibleTop={position.top + dragged.movedPt - dragged.scrollTop}
          />
        ) : null}
      </AnimatedPressable>
    </GestureDetector>
  );
}

/**
 * Where a task carried in from the sidebar would land: an outline over the
 * day with a faint tint, and its title and time on an opaque label just
 * above it, as a carried block's time tag is, the time under the title
 * where the day is too narrow for both. A see-through block printed its
 * text over the blocks it passed, and neither could be read; on the slot,
 * the label covered the title of a block the task would land beside. At
 * the top of the day it sits under the slot (`DROP_LABEL_ABOVE_PT`), and
 * so it does where above it would cover a block's title and under it
 * wouldn't (`dropLabelAbove`). The
 * time is written as a block of that width writes it, its end under its
 * start where both don't fit: with AM and PM always, it was cut ("11:15 AM
 * – 12:0…").
 */
function DropSlot({
  areaWidth,
  color,
  end,
  placement,
  start,
  title,
  titles = [],
}: {
  /** The day's width, which the label keeps within. */
  areaWidth: number;
  color: string | undefined;
  end: Temporal.ZonedDateTime;
  placement: ReturnType<typeof positionStyle>;
  start: Temporal.ZonedDateTime;
  title: string;
  titles?: TitleSpot[];
}) {
  const [labelHeight, setLabelHeight] = useState(DROP_LABEL_ABOVE_PT);
  const surface = useEventSurface(color);
  // In a lane narrower than its label, the label is wider than the lane,
  // over the blocks beside it, and kept within the day: cut to the lane, it
  // read "Ba…" and "2:4…" just as the time it would land at mattered.
  const labelWidth = Math.min(
    Math.max(placement.width, DROP_LABEL_MIN_PT),
    areaWidth
  );
  const labelLeft = Math.min(0, areaWidth - placement.left - labelWidth);
  const above = dropLabelAbove({
    height: labelHeight,
    left: placement.left + labelLeft,
    roomAbove: placement.top >= DROP_LABEL_ABOVE_PT,
    slot: { bottom: placement.top + placement.height, top: placement.top },
    titles,
    width: labelWidth,
  });
  const time = blockTimeText(
    start,
    end,
    blockWidths(labelWidth, true).clockTime,
    true,
    false
  );
  return (
    <View
      className="absolute rounded-md border-2"
      pointerEvents="none"
      style={[placement, { borderColor: surface.bar }]}
    >
      <View
        className="absolute inset-0 rounded-sm opacity-40"
        style={{ backgroundColor: surface.fill }}
      />
      {/* Its own place, as wide as the label may be: inside the lane's
          view, the lane's width held the label to it. */}
      <View
        className={`absolute px-1 ${above ? "pb-1" : "pt-1"}`}
        onLayout={(event) => setLabelHeight(event.nativeEvent.layout.height)}
        style={{
          left: labelLeft,
          width: labelWidth,
          ...(above ? { bottom: "100%" } : { top: "100%" }),
        }}
      >
        <View
          className="border-border bg-popover flex-row flex-wrap items-baseline gap-x-1.5 self-start rounded border px-2 py-0.5"
          style={{ boxShadow: "0 2px 8px rgba(0,0,0,0.16)" }}
        >
          <Text
            className="font-sans-medium max-w-full text-[13px]"
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text className="text-muted-foreground text-[12px]" numberOfLines={1}>
            {time.start}
          </Text>
          {time.end === undefined ? null : (
            <Text
              className="text-muted-foreground text-[12px]"
              numberOfLines={1}
            >
              {time.end}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

/** The least width a drop slot's label takes: a short title and its time. */
const DROP_LABEL_MIN_PT = 120;

/** Room above a drop slot for its label: two lines, as in a narrow day. */
const DROP_LABEL_ABOVE_PT = 48;

/**
 * A narrow task block this long has its checkbox on a line of its own,
 * so done is a tap away: under it a line of title at 45 minutes, and from
 * an hour two and the time. At an hour and over only, a 45-minute task
 * dropped beside a meeting had none, and was marked done from its menu.
 */
const CHECK_ABOVE_MINUTES = 45;
/** That line, and the gap under it (minutes are points). */
const CHECK_LINE_PT = 17;

/** A task's done checkbox, smaller on a block too thin for the usual one. */
function TaskCheckbox({
  compact,
  done,
  onToggle,
  tight,
  title,
}: {
  compact: boolean;
  done: boolean;
  onToggle: () => void;
  tight: boolean;
  title: string;
}) {
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      className="self-start"
      hitSlop={8}
      onPress={(event) => {
        event.stopPropagation();
        onToggle();
      }}
    >
      <View
        className={`items-center justify-center rounded-[3px] border ${tight ? "size-2.5" : "size-3"} ${compact ? "" : "mt-px"} ${done ? "border-primary bg-primary" : "border-foreground/60"}`}
      >
        {done ? (
          <Icon
            as={Check}
            className="text-primary-foreground"
            size={tight ? 7 : 9}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

/** A task's card colours: tinted like an event when its tag has a colour. */
function taskCardStyle(
  color: string | undefined,
  surface: ReturnType<typeof useEventSurface>
) {
  return color
    ? {
        backgroundColor: surface.fill,
        borderColor: surface.border,
        borderLeftColor: surface.bar,
        borderLeftWidth: 3,
      }
    : undefined;
}

function taskCardClass({
  checkAbove,
  colored,
  compact,
  isCovered,
  narrow,
  tight,
}: {
  checkAbove: boolean;
  colored: boolean;
  compact: boolean;
  isCovered: boolean;
  narrow: boolean;
  tight: boolean;
}) {
  return cn(
    "h-full gap-1 overflow-hidden rounded-[5px] border",
    checkAbove ? "flex-col" : "flex-row",
    narrow ? "px-0.5" : "px-1",
    !colored && "border-foreground/20 bg-card",
    compact && !isCovered && "items-center",
    compact && isCovered && !tight && "pt-0.5",
    blockPadding(compact, narrow)
  );
}

/** What a task's card shows, apart from where it is. */
type TaskCardProps = CardFit &
  Omit<BlockTextProps, "width"> & {
    /** Its tag's color; without one the task is a plain card. */
    color: string | undefined;
    done: boolean;
    /** The card's height, in points. */
    height: number;
    lifted: boolean;
    onPress: () => void;
    onToggleDone: () => void;
    /** Open in the inspector. */
    selected?: boolean;
    /** The card's top, in points from midnight, for its pinned text. */
    top: number;
    /** The card's width, which sets how its text is laid out. */
    width: number;
  };

/**
 * A task's card: a checkbox and as much of its text as fits, tinted like
 * an event when its tag has a color. Its block on the grid draws it, and
 * the carry layer while a finger has it.
 */
export function TaskCard({
  color,
  description,
  details,
  done,
  end,
  height,
  lifted,
  minutes,
  onPress,
  onToggleDone,
  selected,
  start,
  title,
  top,
  width,
  ...fit
}: TaskCardProps) {
  const { drawn, text: textMinutes } = shownMinutes(minutes, fit);
  const compact = textMinutes < COMPACT_MINUTES;
  const isCovered = textMinutes < drawn;
  const tight = isTight(textMinutes);
  const surface = useEventSurface(color);
  const { narrow } = blockWidths(width);
  // A narrow block gives the title its width. In the workspace, a tall one
  // keeps its checkbox on a line above the title, so done is a tap away.
  const checkAbove =
    useIsWorkspace() && narrow && textMinutes >= CHECK_ABOVE_MINUTES;
  return (
    <LiftedCard lifted={lifted} selected={selected}>
      <View
        className={taskCardClass({
          checkAbove,
          colored: Boolean(color),
          compact,
          isCovered,
          narrow,
          tight,
        })}
        style={taskCardStyle(color, surface)}
      >
        <PinnedText
          className={`h-full min-w-0 flex-1 ${checkAbove ? "flex-col" : "flex-row"} gap-1`}
          spans={fit.clearSpans}
          top={top}
        >
          {narrow && !checkAbove ? null : (
            <TaskCheckbox
              compact={compact}
              done={done}
              onToggle={onToggleDone}
              tight={tight}
              title={title}
            />
          )}
          <Pressable
            accessibilityHint="Opens the task"
            accessibilityLabel={`${describeBlock(title, start, end, details)}${done ? ", done" : ""}`}
            accessibilityRole="button"
            className={`min-w-0 flex-1 ${compact || checkAbove ? "" : "h-full"}`}
            onPress={(event) => {
              event.stopPropagation();
              onPress();
            }}
          >
            <View className="min-w-0 flex-1" pointerEvents="none">
              <BlockText
                description={description}
                details={details}
                end={end}
                minutes={checkAbove ? textMinutes - CHECK_LINE_PT : textMinutes}
                room={textRoom(textMinutes, drawn, height)}
                start={start}
                struck={done}
                tight={tight}
                title={title}
                width={width}
              />
            </View>
          </Pressable>
        </PinnedText>
      </View>
    </LiftedCard>
  );
}

interface TaskBlockProps
  extends BlockPosition,
    Omit<TaskCardProps, "height" | "lifted" | "top" | "width"> {
  drag: BlockDrag;
  /** Its menu, in the workspace. */
  menu?: BlockMenuSpec;
  /**
   * Carried in from the sidebar and not yet let go: drawn as the slot it
   * would land in (see `DropSlot`).
   */
  passing?: boolean;
  /** While passing: the day's other blocks' title lines, which its label keeps off. */
  titles?: TitleSpot[];
}

/** A scheduled task: a card with a checkbox, tinted like an event when its tag has a color. */
export function TaskBlock({
  done,
  drag,
  end,
  menu,
  minutes,
  onPress,
  passing = false,
  start,
  titles,
  ...rest
}: TaskBlockProps) {
  const placement = positionStyle(rest);
  const dragged = useBlockDrag(drag, placement, rest);
  // While a handle is dragged, the block reads as it would drop.
  const shown = dragged.resized
    ? changedTimes(start, end, dragged.resized)
    : { end, start };
  if (passing) {
    return (
      <DropSlot
        areaWidth={rest.areaWidth}
        color={rest.color}
        end={end}
        placement={placement}
        start={start}
        title={rest.title}
        titles={titles}
      />
    );
  }
  // A done task is the whole block faded, its title struck through in the
  // text colour: muted text under the fade fell to 2:1 against the block.
  // The checkbox and the editor are sibling controls, so VoiceOver reaches
  // both; the outer press area only catches taps on the card's padding.
  return (
    <GestureDetector gesture={dragged.pan}>
      <AnimatedPressable
        accessible={false}
        className={`bg-background absolute rounded-md p-px active:opacity-80 ${done ? "opacity-75" : ""}`}
        hitSlop={rest.hitSlop}
        onPress={(event) => {
          event.stopPropagation();
          onPress();
        }}
        onTouchStart={dragged.lifted ? keepLifted : undefined}
        style={[HOVER, placement, { height: dragged.height }, dragged.style]}
      >
        <LiftedMenu menu={menu} shown={dragged.lifted && !dragged.held} />
        <TaskCard
          {...rest}
          done={done}
          end={shown.end}
          height={dragged.height}
          lifted={dragged.lifted}
          minutes={minutes + (dragged.resized?.lengthen ?? 0)}
          onPress={onPress}
          start={shown.start}
          top={rest.top + dragged.movedPt}
          width={placement.width}
        />
        {dragged.lifted ? (
          <LiftedParts
            blockHeight={dragged.height}
            handles={dragged.handles}
            label={formatTimeRange(shown.start, shown.end)}
            visibleTop={rest.top + dragged.movedPt - dragged.scrollTop}
          />
        ) : null}
      </AnimatedPressable>
    </GestureDetector>
  );
}

/**
 * A carried task's time, hidden while it is over the sidebar: it will have
 * no time there, and a card under the finger stands for it.
 */
export function OffOverSidebar({ children }: { children: ReactNode }) {
  const { overSidebar } = useGridDrag();
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(overSidebar.get() ? 0 : 1, { duration: 120 }),
  }));
  return (
    <Animated.View
      className="absolute inset-0"
      pointerEvents="box-none"
      style={style}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Over a task's block while it is dragged over the sidebar, where letting
 * go takes it off the calendar: the block fades toward the page.
 */
export function LeavingVeil({ gone }: { gone: boolean }) {
  const { overSidebar } = useGridDrag();
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(gone || overSidebar.get() ? 0.7 : 0, {
      duration: 120,
    }),
  }));
  return (
    <Animated.View
      className="bg-background absolute inset-0 rounded-md"
      pointerEvents="none"
      style={style}
    />
  );
}

/** A touch on the lifted block isn't a touch elsewhere, which puts it down. */
function keepLifted(event: GestureResponderEvent) {
  event.stopPropagation();
}

/**
 * A lifted block's time, which short and narrow blocks leave out: a tag
 * above it, or below it where one above would be cut off (`below`).
 */
export function TimeTag({
  below,
  blockHeight,
  label,
}: {
  below: boolean;
  blockHeight: number;
  label: string;
}) {
  return (
    <View
      className="absolute left-0 items-start"
      pointerEvents="none"
      style={{
        // Below, it clears a handle's bar.
        top: below ? blockHeight + 6 : -DRAG_TIME_TAG_PT,
        width: DRAG_TIME_TAG_WIDTH_PT,
      }}
    >
      <View className="bg-foreground rounded px-1">
        <Text
          className="text-background text-[11px]"
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          numberOfLines={1}
        >
          {label}
        </Text>
      </View>
    </View>
  );
}

/** Whether a block `visibleTop` points below the top of the visible grid has its tag below it. */
export function isTagBelow(visibleTop: number): boolean {
  return visibleTop < DRAG_TIME_TAG_PT;
}

/**
 * What a lifted block shows around itself: its time in a tag, and a handle
 * on each edge that can be dragged.
 */
function LiftedParts({
  blockHeight,
  handles,
  label,
  visibleTop,
}: {
  blockHeight: number;
  handles: ResizeHandleProps[];
  label: string;
  /** The block's top, in points below the top of the visible grid. */
  visibleTop: number;
}) {
  return (
    <>
      <TimeTag
        below={isTagBelow(visibleTop)}
        blockHeight={blockHeight}
        label={label}
      />
      {handles.map((handle) => (
        <ResizeHandle key={handle.edge} {...handle} />
      ))}
    </>
  );
}

interface ResizeHandleProps {
  blockHeight: number;
  edge: BlockEdge;
  /** A finger took the handle at `at`, in window points; a worklet. */
  onGrab: (at: { x: number; y: number }) => void;
}

/**
 * The bar on a lifted block's top or bottom edge, which drags its start or
 * its end. It has its own gesture, made only while the block is lifted.
 */
function ResizeHandle({ blockHeight, edge, onGrab }: ResizeHandleProps) {
  const session = useGridDrag();
  const pan = usePanGesture({
    maxPointers: 1,
    // It takes the touch before the grid's scroll does.
    minDistance: 0,
    onActivate: (event) => {
      "worklet";
      onGrab({ x: event.absoluteX, y: event.absoluteY });
    },
    onDeactivate: (event) => {
      "worklet";
      session.release(edge, event.canceled);
    },
    onUpdate: (event) => {
      "worklet";
      session.move(edge, { x: event.absoluteX, y: event.absoluteY });
    },
  });
  const inside = Math.min(HANDLE_TOUCH_INSIDE_PT, blockHeight / 3);
  return (
    <GestureDetector gesture={pan}>
      <View
        className="absolute right-0 left-0 items-center"
        style={{
          height: inside + HANDLE_TOUCH_OUTSIDE_PT,
          // The bar's middle is on the block's edge.
          ...(edge === "start"
            ? {
                paddingTop: HANDLE_TOUCH_OUTSIDE_PT - HANDLE_BAR_PT / 2,
                top: -HANDLE_TOUCH_OUTSIDE_PT,
              }
            : {
                bottom: -HANDLE_TOUCH_OUTSIDE_PT,
                paddingTop: inside - HANDLE_BAR_PT / 2,
              }),
        }}
      >
        <View
          className="border-background bg-foreground w-7 rounded-full border"
          style={{ height: HANDLE_BAR_PT }}
        />
      </View>
    </GestureDetector>
  );
}

/**
 * An all-day event in the row above the grid: one bar over the days it
 * covers on a page.
 */
export function AllDayBlock({
  color,
  continuesAfter,
  continuesBefore,
  onPress,
  reply,
  title,
}: {
  color: string | undefined;
  /** The event goes on past the page's last day, or began before its first. */
  continuesAfter: boolean;
  continuesBefore: boolean;
  onPress: () => void;
  /** The user's answer, when the event is one they were invited to. */
  reply: EventReply | null;
  title: string;
}) {
  const surface = useEventSurface(color, reply);
  const scale = useCalendarTextScale();
  const workspace = useIsWorkspace();
  return (
    <Pressable
      accessibilityLabel={`${title}, all day`}
      accessibilityRole="button"
      className="active:opacity-80"
      onPress={onPress}
      style={{ ...HOVER, height: ALL_DAY_BAR_PT * scale }}
    >
      <Surface
        compact
        continuesAfter={continuesAfter}
        continuesBefore={continuesBefore}
        surface={surface}
      >
        <View className="flex-row items-center gap-0.5">
          {/* On the iPad, a chevron at a cut end: square and open, a bar
              cut at the window's edge read as one that ends there. */}
          {continuesBefore && workspace ? (
            <Icon
              as={ChevronLeft}
              className="text-muted-foreground"
              size={10 * scale}
            />
          ) : null}
          <Text
            className={`font-sans-medium text-foreground min-w-0 flex-1 text-[10px] leading-[13px] ${surface.declined ? "line-through opacity-60" : ""}`}
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            numberOfLines={1}
          >
            {title}
          </Text>
          {continuesAfter && workspace ? (
            <Icon
              as={ChevronRight}
              className="text-muted-foreground"
              size={10 * scale}
            />
          ) : null}
        </View>
      </Surface>
    </Pressable>
  );
}

/**
 * A task with a day and no time, in the row above the grid: a bar on its
 * day with its checkbox, tinted like an event when its tag has a colour.
 */
export function AllDayTaskBlock({
  color,
  done,
  onPress,
  onToggleDone,
  title,
}: {
  color: string | undefined;
  done: boolean;
  onPress: () => void;
  onToggleDone: () => void;
  title: string;
}) {
  const surface = useEventSurface(color);
  const scale = useCalendarTextScale();
  return (
    <View
      // A done task is the whole bar faded, as its block is.
      className={`flex-row items-center gap-1 overflow-hidden rounded-[5px] border px-1 ${color ? "" : "border-foreground/20 bg-card"} ${done ? "opacity-75" : ""}`}
      style={[
        { height: ALL_DAY_BAR_PT * scale },
        taskCardStyle(color, surface),
      ]}
    >
      <TaskCheckbox
        compact
        done={done}
        onToggle={onToggleDone}
        tight
        title={title}
      />
      <Pressable
        accessibilityHint="Opens the task"
        accessibilityLabel={`${title}, all day${done ? ", done" : ""}`}
        accessibilityRole="button"
        className="h-full min-w-0 flex-1 justify-center active:opacity-80"
        onPress={onPress}
      >
        <Text
          className={`font-sans-medium text-foreground text-[10px] leading-[13px] ${done ? "line-through" : ""}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          numberOfLines={1}
        >
          {title}
        </Text>
      </Pressable>
    </View>
  );
}
