import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import type { EventReply } from "@kompose/state/google-event-guests";
import { extractMeetingLink } from "@kompose/state/meeting";
import {
  formatClockRange,
  formatTimeRange,
} from "@kompose/state/temporal-utils";
import * as Haptics from "expo-haptics";
import type { LucideIcon } from "lucide-react-native";
import { Check, MapPin, Video } from "lucide-react-native";
import type { ReactNode } from "react";
import { createContext, use, useEffect, useRef, useState } from "react";
import type { GestureResponderEvent } from "react-native";
import { Pressable, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Temporal } from "temporal-polyfill";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { mixColor } from "@/lib/color-mix";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_OUT_CSS } from "@/lib/easing";
import { THEME } from "@/lib/theme";
import { ALL_DAY_BAR_PT } from "./all-day-bars";
import type { BlockChange, BlockEdge } from "./block-drag";
import { changedTimes } from "./block-drag";
import {
  breakAtSoftHyphen,
  cutTitle,
  fitBlockRest,
  hyphenate,
  isStub,
  lineBottoms,
  TIME_PT,
  titleWords,
  wholeLinesHeight,
  wholeWordsThatFit,
} from "./block-fit";
import { useGridDrag } from "./drag-session";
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
  { hourHeight, minHeight = 0, uncoveredMinutes }: BlockPosition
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

interface BlockPosition {
  /** Width of the day's block area in points, less the create strip. */
  areaWidth: number;
  /**
   * For a long block: its stretches that nothing is drawn over, which its
   * text is pinned in while its top is scrolled away. See `PinnedText`.
   */
  clearSpans?: Span[];
  columnIndex?: number;
  columnSpan?: number;
  height: number;
  /** How far past its top and bottom a short block takes touches. */
  hitSlop?: { bottom: number; top: number };
  /** The grid's hour height in points. */
  hourHeight: number;
  /** The least it is drawn tall, however short its time; see `minBlockHeight`. */
  minHeight?: number;
  /** Indent level from the collision layout; see ItemLayout.stackDepth. */
  stackDepth?: number;
  top: number;
  totalColumns?: number;
  /**
   * Minutes before a later item is drawn over this one (ItemLayout); the
   * text fits that part, top-aligned, so it isn't cut off mid-line.
   */
  uncoveredMinutes?: number;
  zIndex?: number;
}

/** Points per indent level, so the items underneath keep an edge in view. */
const STACK_INDENT_PT = 8;
/** Deeper levels stop indenting, so a block never gets too narrow to read. */
const MAX_STACK_INDENT_LEVELS = 3;

/**
 * Shared collision layout (packages/state/src/collision-utils.ts) in points:
 * indent by the level, then split the rest into the group's columns.
 */
function positionStyle({
  areaWidth,
  columnIndex = 0,
  columnSpan = 1,
  height,
  stackDepth = 0,
  top,
  totalColumns = 1,
  zIndex = 1,
}: BlockPosition) {
  const indent =
    Math.min(stackDepth, MAX_STACK_INDENT_LEVELS) * STACK_INDENT_PT;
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

/** Narrower than this, times drop AM/PM (the 3-day view on a phone). */
const CLOCK_TIME_BLOCK_PT = 120;

/**
 * Narrower than this (four side by side in a 3-day column), a block is its
 * colour alone: it holds one letter and an ellipsis, which says nothing,
 * and no time fits either.
 */
const BARE_BLOCK_PT = 32;

/**
 * A block at least this wide (one with the 1-day view's column to itself)
 * sets its text larger: the default sizes are for a 3-day column, and read
 * small in a block three times as wide.
 */
const WIDE_BLOCK_PT = 200;
/**
 * As large as still shows the time in a 45-minute block (`minutesFor`). An
 * hour-long block then lists its details beside the time, where a wide
 * block has the room, rather than on rows of their own.
 */
const WIDE_TYPE_SCALE = 1.15;

/** The widths that set how a block's text is laid out. */
function blockWidths(width: number) {
  return {
    bare: width < BARE_BLOCK_PT,
    clockTime: width < CLOCK_TIME_BLOCK_PT,
    narrow: width < NARROW_BLOCK_PT,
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
    ? (minutes - 6) / (12 * scale)
    : (minutes - BLOCK_CHROME_PT) / (14 * scale);
  return Math.max(1, Math.floor(lines));
}

/** The title's line: 12pt in a thin or narrow block, 14pt otherwise. */
function titleLinePt(tight: boolean, narrow: boolean) {
  return tight || narrow ? 12 : 14;
}

/** `BlockTitle` with no word that fits before an ellipsis: iOS cuts it. */
const CUT_BY_IOS = 0;
/** `BlockTitle` whose first word is too long for a line: cut on one line. */
const FIRST_WORD_TOO_LONG = -1;
/** `BlockTitle` with too little of its first word on a line to be read: none. */
const NOT_DRAWN = -2;

/**
 * The lines a title is laid out on: one more than it may take, out of
 * sight, to find the words that fit, until iOS is left to cut it.
 */
function titleLinesLaidOut(kept: number, maxLines: number) {
  if (kept === FIRST_WORD_TOO_LONG) {
    return 1;
  }
  return kept === CUT_BY_IOS ? maxLines : maxLines + 1;
}

/**
 * A block's title: one line in a short block, as many as fit otherwise.
 * It keeps its words whole. Left to itself iOS cuts the last line in the
 * middle of a word, and breaks a word too long for a line across two. So
 * the title is laid out with one line more than it may take, the extra one
 * out of sight, and loses words from its end until what is left fits
 * (`wholeWordsThatFit`), ending in an ellipsis after a whole word.
 *
 * A narrow block's long words carry soft hyphens (`hyphenate`), so one too
 * long for a line breaks between syllables with a hyphen drawn ("Quar-",
 * "terly"; `breakAtSoftHyphen` sets each break), and a word cut there
 * counts as whole. Another block's take them once its first word is too
 * long for a line, as with larger text. A first word with no break that
 * fits a line (in a lane inside a lane in the week) is cut on one line
 * ("Stan…"): iOS would break it anywhere, with no hyphen. Where that leaves
 * too little to read ("R…", `isStub`) the block draws no title: its colour
 * says what calendar it is, and a tap or VoiceOver (the block's label)
 * gives the rest. Where no word fits before the ellipsis, iOS ends the
 * last line itself.
 */
function BlockTitle({
  maxLines,
  narrow,
  oneLine,
  onLines,
  scale,
  struck,
  tight,
  title,
}: {
  maxLines: number;
  narrow: boolean;
  oneLine: boolean;
  /** The lines the title takes, for fitting what goes under it. */
  onLines?: (lines: number) => void;
  scale: number;
  struck: boolean;
  tight: boolean;
  title: string;
}) {
  // A narrow block's long words may break at a hyphen from the start, and
  // another's once its first word is too long for a line (larger text).
  const [hyphenated, setHyphenated] = useState(narrow);
  // With the breaks set in it so far (`breakAtSoftHyphen`).
  const [broken, setBroken] = useState<string | null>(null);
  const text = broken ?? (hyphenated ? hyphenate(title) : title);
  const words = titleWords(text);
  // How many of its words are drawn whole, or how iOS cuts it.
  const [kept, setKept] = useState(words.length);
  const linePt = titleLinePt(tight, narrow);
  if (kept === NOT_DRAWN) {
    return null;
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
        numberOfLines={titleLinesLaidOut(kept, maxLines)}
        onTextLayout={(event) => {
          const lines = event.nativeEvent.lines.map((line) => line.text);
          const withBreak =
            kept === words.length ? breakAtSoftHyphen(text, lines) : null;
          if (withBreak !== null) {
            setBroken(withBreak);
            return;
          }
          const fit = kept > 0 ? wholeWordsThatFit(lines, maxLines) : null;
          if (fit === null) {
            onLines?.(Math.min(lines.length, maxLines));
            return;
          }
          const firstTooLong = fit === 0 && kept === words.length;
          if (firstTooLong && !hyphenated) {
            setHyphenated(true);
            return;
          }
          if (firstTooLong) {
            setKept(isStub(lines[0] ?? "") ? NOT_DRAWN : FIRST_WORD_TOO_LONG);
            return;
          }
          // The ellipsis can push the last word kept off its line.
          setKept(Math.max(Math.min(fit, kept - 1), CUT_BY_IOS));
        }}
        // A narrow block's smaller title keeps short words ("Lunch",
        // "Dentist") whole on a line.
        style={blockType(narrow ? 10 : 11, linePt, scale)}
      >
        {kept <= 0 || kept === words.length ? text : cutTitle(words, kept)}
      </Text>
    </View>
  );
}

/** The time line: the time first, and values that don't fit beside it drop out. */
function BlockTimeRow({
  children,
  clockTime,
  end,
  meta,
  scale,
  start,
}: {
  children: ReactNode;
  clockTime: boolean;
  end: Temporal.ZonedDateTime;
  meta: string;
  scale: number;
  start: Temporal.ZonedDateTime;
}) {
  // An overnight range keeps AM/PM (and dates when it needs them).
  const text =
    clockTime && start.toPlainDate().equals(end.toPlainDate())
      ? formatClockRange(start, end)
      : formatTimeRange(start, end);
  return (
    <View
      className="flex-row flex-wrap items-center gap-x-1 overflow-hidden"
      style={{ height: 13 * scale }}
    >
      <Text
        allowFontScaling={false}
        className={`max-w-full ${meta}`}
        numberOfLines={1}
        style={blockType(10, 13, scale)}
      >
        {text}
      </Text>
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
  const { clockTime, narrow, wide } = blockWidths(width);
  // Secondary text at AA contrast on every Google color in both themes.
  const { isDarkColorScheme } = useColorScheme();
  const meta = isDarkColorScheme ? "text-foreground/70" : "text-foreground/80";
  const calendarScale = Math.min(
    useCalendarTextScale() * (wide ? WIDE_TYPE_SCALE : 1),
    MAX_CALENDAR_TEXT_SCALE
  );
  // A block whose height bounds it to one line grows that line only as far
  // as its room, so the line is never clipped or covered.
  const line = titleLinePt(tight, narrow);
  const scale =
    room === undefined
      ? calendarScale
      : Math.min(calendarScale, Math.max(1, room / line));
  // Short blocks keep one line, unless narrow: then the title takes the
  // lines (titleLines) and the time is left out.
  const isShort =
    !narrow && minutes < minutesFor(TITLE_ONLY_MINUTES, 14 + 13, scale);
  const maxTitleLines = isShort ? 1 : titleLines(minutes, narrow, scale);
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
  const showsDetails =
    minutes >= minutesFor(DETAILS_MINUTES, titlePt + 13 + 15, scale);
  // Beside the title they share its line, so nothing sits lower and is cut
  // off by a thin block's edge.
  const inline = inlineDetails(details, meta, scale, isShort ? line : 13);
  const rest = fitBlockRest({
    detailCount: showsDetails ? details.length : 0,
    // What's left under the title and time (minutes are points).
    roomPt: minutes - BLOCK_CHROME_PT - (titlePt + TIME_PT) * scale,
    scale,
  });
  return (
    <WholeLines
      bottoms={lineBottoms({
        ...rest,
        hasTime: fitsRest,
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
        />
        {isShort ? (
          <Text
            allowFontScaling={false}
            className={meta}
            style={blockType(10, line, scale)}
          >
            {start.toLocaleString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            })}
          </Text>
        ) : null}
        {isShort ? inline : null}
      </View>
      {fitsRest ? (
        <BlockTimeRow
          clockTime={clockTime}
          end={end}
          meta={meta}
          scale={scale}
          start={start}
        >
          {showsDetails ? null : inline}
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
const LIFTED_RIM_DARK = mixColor(
  THEME.dark.foreground,
  THEME.dark.background,
  0.6
);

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
}: {
  children: ReactNode;
  lifted: boolean;
  pointerEvents?: "none";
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
        outlineColor:
          lifted && isDarkColorScheme ? LIFTED_RIM_DARK : "transparent",
        outlineWidth: 1,
        shadowColor: "#000",
        shadowOffset: { height: 4, width: 0 },
        shadowOpacity: lifted ? 0.22 : 0,
        shadowRadius: 8,
        transform: [{ scale: lifted && !reducedMotion ? 1.02 : 1 }],
        transitionDuration: 120,
        transitionProperty: ["transform", "shadowOpacity", "outlineColor"],
        transitionTimingFunction: EASE_OUT_CSS,
      }}
    >
      {children}
    </Animated.View>
  );
}

/** How long a press on a block waits before it picks the block up to drag. */
export const DRAG_HOLD_MS = 400;
/** A lifted block is drawn over every other block in its day. */
const LIFTED_Z_INDEX = 1000;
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

const NO_CHANGE: BlockChange = { days: 0, lengthen: 0, minutes: 0 };

/** A block of the grid, which a drag moves on the UI thread. */
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** What a block needs to be dragged to a new time or length. */
export interface BlockDrag {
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
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
}

/**
 * A hold picks a block up and a drag then moves it, by 15-minute steps and
 * to the day under the finger. Let go where it was, it stays lifted, and a
 * drag on a handle then changes its start or its end. The grid's drag
 * session (`drag-session.ts`) follows the finger on the UI thread: it moves
 * the block, scrolls the grid and turns the page. This hook returns the
 * gesture for the block's `GestureDetector`, what its handles need, what
 * the drag has changed (null when nothing; kept after a drop until the save
 * redraws the block), and the style that draws it so. A block with no
 * `drag` can't be picked up.
 */
function useBlockDrag(
  drag: BlockDrag | undefined,
  placement: { height: number; left: number },
  { hourHeight, minHeight = 0 }: BlockPosition
) {
  const session = useGridDrag();
  const [change, setChange] = useState<BlockChange | null>(null);
  // While a finger has the block or one of its handles.
  const [held, setHeld] = useState(false);
  // How far the grid was scrolled at the block's last step.
  const [scrollTop, setScrollTop] = useState(0);
  const follow = (next: BlockChange, scrolledTo: number) => {
    Haptics.selectionAsync().catch(() => undefined);
    setChange(next);
    setScrollTop(scrolledTo);
  };
  // The drop is told to the latest `onEnd`, not the one of the moment the
  // hold began: a repeating event's series loads while it is held, and the
  // drop's question needs it.
  const latestDrag = useRef(drag);
  useEffect(() => {
    latestDrag.current = drag;
  });
  const letGo = (next: BlockChange, canceled: boolean) => {
    const isSame = next.days === 0 && next.minutes === 0 && next.lengthen === 0;
    const dropped = canceled || isSame ? null : next;
    setHeld(false);
    setChange(dropped);
    latestDrag.current?.onEnd(dropped, () =>
      session.undo(() => setChange(null))
    );
  };
  const hold = (scrolledTo: number) => {
    session.listen({ onDrop: letGo, onStep: follow });
    setHeld(true);
    setScrollTop(scrolledTo);
    drag?.onHold();
  };
  const taken = {
    endMinutes: drag?.endMinutes ?? 0,
    height: placement.height,
    minHeight,
    startMinutes: drag?.startMinutes ?? 0,
  };
  const pan = usePanGesture({
    activateAfterLongPress: DRAG_HOLD_MS,
    enabled: drag !== undefined,
    // Two fingers are a pinch, which zooms the grid.
    maxPointers: 1,
    onActivate: (event) => {
      "worklet";
      const scrolledTo = session.grab(
        { ...taken, part: "body" },
        { x: event.absoluteX, y: event.absoluteY },
        // The left edge of the block's day.
        event.absoluteX - event.x - placement.left
      );
      if (scrolledTo !== null) {
        scheduleOnRN(hold, scrolledTo);
        scheduleOnRN(liftHaptic);
      }
    },
    onDeactivate: (event) => {
      "worklet";
      session.release("body", event.canceled);
    },
    onUpdate: (event) => {
      "worklet";
      session.move("body", { x: event.absoluteX, y: event.absoluteY });
    },
  });
  const lifted = drag?.lifted ?? false;
  const { lengthen, minutes } = change ?? NO_CHANGE;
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
              scheduleOnRN(hold, scrolledTo);
            }
          },
        }))
      : [];
  return {
    change,
    handles,
    height,
    lifted,
    movedPt,
    pan,
    scrollTop,
    style:
      drag && (lifted || change)
        ? [
            { opacity: lifted ? 0.9 : 1, zIndex: LIFTED_Z_INDEX },
            // The session's place for it, from the hold until its save
            // draws it there.
            held || change ? session.style : null,
          ]
        : null,
  };
}

function liftHaptic() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
    () => undefined
  );
}

interface EventBlockProps
  extends BlockPosition,
    Omit<BlockTextProps, "struck" | "width"> {
  color: string | undefined;
  /** Lets a hold pick the event up to move it; without it the block stays put. */
  drag?: BlockDrag;
  /** Opens the editor. Without it, taps still don't fall through to the grid. */
  onPress?: () => void;
  /** The user's answer, when the event is one they were invited to. */
  reply?: EventReply | null;
}

/** A timed Google event, or a workout, on the grid. */
export function EventBlock({
  color,
  details,
  drag,
  end,
  minutes,
  onPress,
  reply,
  start,
  title,
  ...position
}: EventBlockProps) {
  const surface = useEventSurface(color, reply);
  const placement = positionStyle(position);
  const widths = blockWidths(placement.width);
  const dragged = useBlockDrag(drag, placement, position);
  const { drawn, text: textMinutes } = shownMinutes(
    minutes + (dragged.change?.lengthen ?? 0),
    position
  );
  // While dragged, the block sits and reads as it would drop.
  const shown = dragged.change
    ? changedTimes(start, end, dragged.change)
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
        style={[placement, { height: dragged.height }, dragged.style]}
      >
        <LiftedCard lifted={dragged.lifted} pointerEvents="none">
          <Surface
            compact={textMinutes < COMPACT_MINUTES}
            covered={textMinutes < drawn}
            narrow={widths.narrow}
            surface={surface}
            tight={isTight(textMinutes)}
          >
            {widths.bare ? null : (
              <PinnedText
                className={`min-w-0 flex-1 ${surface.declined ? "opacity-60" : ""}`}
                spans={position.clearSpans}
                top={position.top + dragged.movedPt}
              >
                <BlockText
                  details={details}
                  end={shown.end}
                  minutes={textMinutes}
                  room={textRoom(textMinutes, drawn, dragged.height)}
                  start={shown.start}
                  struck={surface.declined}
                  tight={isTight(textMinutes)}
                  title={title}
                  width={placement.width}
                />
              </PinnedText>
            )}
          </Surface>
        </LiftedCard>
        {dragged.lifted && drag ? (
          <LiftedParts
            {...shown}
            blockHeight={dragged.height}
            handles={dragged.handles}
            visibleTop={position.top + dragged.movedPt - dragged.scrollTop}
          />
        ) : null}
      </AnimatedPressable>
    </GestureDetector>
  );
}

interface TaskBlockProps extends BlockPosition, Omit<BlockTextProps, "width"> {
  /** Its tag's color; without one the task is a plain card. */
  color: string | undefined;
  done: boolean;
  drag: BlockDrag;
  onPress: () => void;
  onToggleDone: () => void;
}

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

/** A scheduled task: a card with a checkbox, tinted like an event when its tag has a color. */
export function TaskBlock({
  color,
  description,
  details,
  done,
  drag,
  end,
  minutes,
  onPress,
  onToggleDone,
  start,
  title,
  ...position
}: TaskBlockProps) {
  const placement = positionStyle(position);
  const dragged = useBlockDrag(drag, placement, position);
  const { drawn, text: textMinutes } = shownMinutes(
    minutes + (dragged.change?.lengthen ?? 0),
    position
  );
  const compact = textMinutes < COMPACT_MINUTES;
  const isCovered = textMinutes < drawn;
  const tight = isTight(textMinutes);
  const surface = useEventSurface(color);
  const { bare, narrow } = blockWidths(placement.width);
  // While dragged, the block sits and reads as it would drop.
  const shown = dragged.change
    ? changedTimes(start, end, dragged.change)
    : { end, start };
  // A done task is the whole block faded, its title struck through in the
  // text colour: muted text under the fade fell to 2:1 against the block.
  // The checkbox and the editor are sibling controls, so VoiceOver reaches
  // both; the outer press area only catches taps on the card's padding.
  return (
    <GestureDetector gesture={dragged.pan}>
      <AnimatedPressable
        accessible={false}
        className={`bg-background absolute rounded-md p-px active:opacity-80 ${done ? "opacity-75" : ""}`}
        hitSlop={position.hitSlop}
        onPress={(event) => {
          event.stopPropagation();
          onPress();
        }}
        onTouchStart={dragged.lifted ? keepLifted : undefined}
        style={[placement, { height: dragged.height }, dragged.style]}
      >
        <LiftedCard lifted={dragged.lifted}>
          <View
            className={`h-full flex-row gap-1 overflow-hidden rounded-[5px] border ${narrow ? "px-0.5" : "px-1"} ${color ? "" : "border-foreground/20 bg-card"} ${compact && !isCovered ? "items-center" : ""} ${compact && isCovered && !tight ? "pt-0.5" : ""} ${blockPadding(compact, narrow)}`}
            style={
              color
                ? {
                    backgroundColor: surface.fill,
                    borderColor: surface.border,
                    borderLeftColor: surface.bar,
                    borderLeftWidth: 3,
                  }
                : undefined
            }
          >
            <PinnedText
              className="h-full min-w-0 flex-1 flex-row gap-1"
              spans={position.clearSpans}
              top={position.top + dragged.movedPt}
            >
              {/* Narrow blocks give the checkbox's room to the title; done is
              in the editor. */}
              {narrow ? null : (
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
                className={`min-w-0 flex-1 ${compact ? "" : "h-full"}`}
                onPress={(event) => {
                  event.stopPropagation();
                  onPress();
                }}
              >
                {bare ? null : (
                  <View className="min-w-0 flex-1" pointerEvents="none">
                    <BlockText
                      description={description}
                      details={details}
                      end={shown.end}
                      minutes={textMinutes}
                      room={textRoom(textMinutes, drawn, dragged.height)}
                      start={shown.start}
                      struck={done}
                      tight={tight}
                      title={title}
                      width={placement.width}
                    />
                  </View>
                )}
              </Pressable>
            </PinnedText>
          </View>
        </LiftedCard>
        {dragged.lifted ? (
          <LiftedParts
            {...shown}
            blockHeight={dragged.height}
            handles={dragged.handles}
            visibleTop={position.top + dragged.movedPt - dragged.scrollTop}
          />
        ) : null}
      </AnimatedPressable>
    </GestureDetector>
  );
}

/** A touch on the lifted block isn't a touch elsewhere, which puts it down. */
function keepLifted(event: GestureResponderEvent) {
  event.stopPropagation();
}

/**
 * What a lifted block shows around itself. The time it would have, which
 * short and narrow blocks leave out: a tag above the block, or below it at
 * the top of the visible grid, where one above would be cut off. And a
 * handle on each edge that can be dragged.
 */
function LiftedParts({
  blockHeight,
  end,
  handles,
  start,
  visibleTop,
}: {
  blockHeight: number;
  end: Temporal.ZonedDateTime;
  handles: ResizeHandleProps[];
  start: Temporal.ZonedDateTime;
  /** The block's top, in points below the top of the visible grid. */
  visibleTop: number;
}) {
  return (
    <>
      <View
        className="absolute left-0 items-start"
        pointerEvents="none"
        style={{
          // Below, it clears the handle's bar.
          top:
            visibleTop < DRAG_TIME_TAG_PT ? blockHeight + 6 : -DRAG_TIME_TAG_PT,
          width: DRAG_TIME_TAG_WIDTH_PT,
        }}
      >
        <View className="bg-foreground rounded px-1">
          <Text
            className="text-background text-[11px]"
            maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
            numberOfLines={1}
          >
            {formatTimeRange(start, end)}
          </Text>
        </View>
      </View>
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
  return (
    <Pressable
      accessibilityLabel={`${title}, all day`}
      accessibilityRole="button"
      className="active:opacity-80"
      onPress={onPress}
      style={{ height: ALL_DAY_BAR_PT * scale }}
    >
      <Surface
        compact
        continuesAfter={continuesAfter}
        continuesBefore={continuesBefore}
        surface={surface}
      >
        <Text
          className={`font-sans-medium text-foreground text-[10px] leading-[13px] ${surface.declined ? "line-through opacity-60" : ""}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          numberOfLines={1}
        >
          {title}
        </Text>
      </Surface>
    </Pressable>
  );
}
