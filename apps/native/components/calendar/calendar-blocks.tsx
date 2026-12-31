import { taskTagSwatch } from "@kompose/api/routers/tag/colors";
import type { Task } from "@kompose/api/routers/task/contract";
import type { EventReply } from "@kompose/google-cal/event-guests";
import { extractMeetingLink } from "@kompose/google-cal/meeting";
import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  formatClockRange,
  formatClockTime,
  formatTimeRange,
} from "@kompose/state/temporal-utils";
import type { LucideIcon } from "lucide-react-native";
import Check from "lucide-react-native/icons/check";
import MapPin from "lucide-react-native/icons/map-pin";
import Video from "lucide-react-native/icons/video";
import type { ReactElement, ReactNode } from "react";
import { createContext, use, useEffect, useRef, useState } from "react";
import type { GestureResponderEvent } from "react-native";
import { Pressable, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  createAnimatedComponent,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Temporal } from "temporal-polyfill";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useHeldPress } from "@/hooks/use-held-press";
import { darkColor, mixColor } from "@/lib/color-mix";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_OUT_CSS } from "@/lib/easing";
import { selectionHaptic } from "@/lib/haptics";
import { THEME } from "@/lib/theme";
import type { BlockMenuHandle } from "@/modules/key-commands";
import { BlockMenu } from "@/modules/key-commands";
import { ALL_DAY_BAR_PT } from "./all-day-bars";
import type { BlockChange, BlockEdge } from "./block-drag";
import { changedTimes, resizedHeight, unmoved } from "./block-drag";
import {
  breakAtSoftHyphen,
  cutTitle,
  fitBlockRest,
  hyphenate,
  isStub,
  lineBottoms,
  NARROW_BLOCK_PT,
  NARROW_TITLE_PT,
  RAIL_BAR_PT,
  ROW_PT,
  SLIM_BLOCK_PT,
  SLIM_TITLE_PT,
  TIME_PT,
  titleWords,
  wholeLinesHeight,
  wholeWordsThatFit,
} from "./block-fit";
import type { BlockMenuSpec } from "./block-menu";
import type { Carry, CarryEnd } from "./carry";
import { useCarryGesture } from "./carry";
import type { Grab } from "./drag-session";
import { useGridDrag } from "./drag-session";
import { HoursTopContext } from "./time-grid";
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
 * One slot, as on web, so back-to-back 15-minute blocks don't overlap; more
 * where a pinch makes a slot shorter than `MIN_DRAWN_PT`. The collision
 * layout is given the same length.
 */
export function minDrawnMinutes(hourHeight: number): number {
  return Math.max(15, Math.ceil((MIN_DRAWN_PT * DEFAULT_HOUR_PT) / hourHeight));
}

/**
 * In points. The text's cut-offs below call them minutes: they are written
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

/** Base cutoff for a separate time row. */
const TITLE_ONLY_MINUTES = 45;
/** Base cutoff for detail rows. */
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

/** Base cutoff below which blocks use compact padding. */
const COMPACT_MINUTES = 30;

/** `scale` already holds the system text size, so these texts turn the system's scaling off. */
function blockType(size: number, line: number, scale: number) {
  return { fontSize: size * scale, lineHeight: line * scale };
}

export interface BlockDetail {
  icon: LucideIcon;
  label: string;
  /** Show only with the whole label: the icon alone says nothing. */
  needsLabel?: boolean;
  /** A value kept beside the title or time in short blocks, such as strain. */
  short?: string;
}

/** Title, time, and details as one sentence for VoiceOver. */
export function describeBlock(
  title: string,
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  details: { label: string; spoken?: string }[] = []
): string {
  return [
    title,
    formatTimeRange(start, end),
    ...details.map((d) => d.spoken ?? d.label),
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

interface CardFit {
  /** A long block's stretches that nothing is drawn over, for its pinned text. */
  clearSpans?: Span[];
  hourHeight: number;
  /** The least it is drawn tall, however short its time; see `minBlockHeight`. */
  minHeight?: number;
  /** Minutes before a "+N" badge is drawn over it; the text fits that part. */
  uncoveredMinutes?: number;
}

interface BlockPosition extends CardFit {
  /** Width of the day's block area in points, less the create strip. */
  areaWidth: number;
  columnIndex: number;
  columnSpan: number;
  height: number;
  hitSlop?: { bottom: number; top: number };
  /** Points at the area's left kept for rails beside the lanes. */
  inset: number;
  top: number;
  totalColumns: number;
  zIndex: number;
}

/**
 * Shared collision layout (packages/state/src/collision-utils.ts) in points:
 * the area split into the group's lanes.
 */
function positionStyle({
  areaWidth,
  columnIndex,
  columnSpan,
  height,
  inset,
  top,
  totalColumns,
  zIndex,
}: BlockPosition) {
  const lane = (areaWidth - inset) / totalColumns;
  return {
    height,
    left: inset + lane * columnIndex,
    top,
    width: lane * columnSpan,
    zIndex,
  };
}

interface BlockTextProps {
  /**
   * Drawn by the carry layer, which changes its width between the all-day
   * row and the hours: its title's fit isn't kept.
   */
  carried?: boolean;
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
  /**
   * The card's parts beside the text (a colour bar, a checkbox), told apart:
   * with `width`, they set the room a title fits in.
   */
  sides: string;
  start: Temporal.ZonedDateTime;
  struck: boolean;
  /** Fit the title on one 12pt line, for a thin block or strip. */
  tight: boolean;
  title: string;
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

/** Narrower than this, times drop AM/PM (the 3-day view on a phone). */
const CLOCK_TIME_BLOCK_PT = 120;

/**
 * A block at least this wide (one with the 1-day view's column to itself)
 * sets its text larger: the default sizes are for a 3-day column.
 */
const WIDE_BLOCK_PT = 200;
/** As large as still shows the time in a 45-minute block (`minutesFor`). */
const WIDE_TYPE_SCALE = 1.15;

function blockWidths(width: number) {
  return {
    clockTime: width < CLOCK_TIME_BLOCK_PT,
    narrow: width < NARROW_BLOCK_PT,
    slim: width < SLIM_BLOCK_PT,
    wide: width >= WIDE_BLOCK_PT,
  };
}

function sidePadding(
  { narrow, slim }: { narrow: boolean; slim: boolean },
  wide: string
) {
  if (slim) {
    return "pl-0.5 pr-px";
  }
  return narrow ? "px-0.5" : wide;
}

/**
 * Title lines that fit. A narrow block drops its time line and padding: its
 * lines have its visible minutes (points, at 60pt an hour) less 6pt, the
 * 1pt gap below it, its ring, border, and 1pt top padding.
 */
function titleLines(
  minutes: number,
  { line, narrow }: { line: number; narrow: boolean },
  scale: number
): number {
  const lines = narrow
    ? (minutes - 6) / (line * scale)
    : (minutes - BLOCK_CHROME_PT) / (14 * scale);
  return Math.max(1, Math.floor(lines));
}

/** A narrow block's 10pt keeps short words ("Lunch", "Dentist") whole on a line. */
function titleType(
  tight: boolean,
  { narrow, slim }: { narrow: boolean; slim: boolean }
) {
  if (slim) {
    return { line: 11, narrow, size: SLIM_TITLE_PT };
  }
  if (narrow) {
    return { line: 12, narrow, size: NARROW_TITLE_PT };
  }
  return { line: tight ? 12 : 14, narrow, size: 11 };
}

/**
 * A block narrower than this (a lane of a busy day in 3 days) caps its
 * title's lines: a word or a syllable a line, a dozen lines read as none.
 */
const CAPPED_TITLE_BLOCK_PT = 60;
const CAPPED_TITLE_LINES = 4;

/** `BlockTitle` with no word that fits before an ellipsis: iOS cuts it. */
const CUT_BY_IOS = 0;
/** `BlockTitle` whose first word is too long for a line: cut on one line. */
const FIRST_WORD_TOO_LONG = -1;
/** `BlockTitle` with too little of its first word on a line to be read: none. */
const NOT_DRAWN = -2;

function titleLinesLaidOut(kept: number, maxLines: number) {
  if (kept === FIRST_WORD_TOO_LONG) {
    return 1;
  }
  return kept === CUT_BY_IOS ? maxLines : maxLines + 1;
}

/** Where a title's fit ended, with the lines it took. */
interface TitleFit {
  broken: string | null;
  hyphenated: boolean;
  kept: number;
  lines: number;
}

/**
 * Each title's fit by `fitKey`, so a title drawn again (a page turned back
 * to, an event that repeats) is laid out once instead of a few times.
 */
const titleFits = new Map<string, TitleFit>();

function keptTitleFit(fitKey: string | undefined) {
  return fitKey === undefined ? undefined : titleFits.get(fitKey);
}

function rememberTitleFit(fitKey: string | undefined, fit: TitleFit) {
  if (fitKey === undefined) {
    return;
  }
  if (titleFits.size >= 2000) {
    titleFits.clear();
  }
  titleFits.set(fitKey, fit);
}

/** Keeps a title's words whole; how and why is in documents/mobile.md, "Blocks". */
function BlockTitle({
  fitKey,
  maxLines,
  oneLine,
  onLines,
  scale,
  struck,
  title,
  type,
}: {
  /** The title and everything its fit depends on, to keep the fit under. */
  fitKey?: string;
  maxLines: number;
  oneLine: boolean;
  /** The lines the title takes, for fitting what goes under it. */
  onLines?: (lines: number) => void;
  scale: number;
  struck: boolean;
  title: string;
  type: ReturnType<typeof titleType>;
}) {
  // Narrow blocks allow hyphenation from the start.
  const fitted = keptTitleFit(fitKey);
  const [hyphenated, setHyphenated] = useState(
    fitted?.hyphenated ?? type.narrow
  );
  // With the breaks set in it so far (`breakAtSoftHyphen`).
  const [broken, setBroken] = useState(fitted?.broken ?? null);
  const text = broken ?? (hyphenated ? hyphenate(title) : title);
  const words = titleWords(text);
  // How many of its words are drawn whole, or how iOS cuts it.
  const [kept, setKept] = useState(fitted?.kept ?? words.length);
  const unbrokenTitle =
    !hyphenated && kept === words.length ? title : undefined;
  if (kept === NOT_DRAWN) {
    return null;
  }
  return (
    <View
      className={oneLine ? "max-w-full" : "shrink"}
      // `scroll` clips as `hidden` does, but Yoga lays the text out at its
      // own height: under `hidden` the extra line never shows up.
      style={{ maxHeight: maxLines * type.line * scale, overflow: "scroll" }}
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
          const fit =
            kept > 0 ? wholeWordsThatFit(lines, maxLines, unbrokenTitle) : null;
          if (fit === null) {
            const taken = Math.min(lines.length, maxLines);
            rememberTitleFit(fitKey, {
              broken,
              hyphenated,
              kept,
              lines: taken,
            });
            onLines?.(taken);
            return;
          }
          if (fit === "hyphenate") {
            setHyphenated(true);
            return;
          }
          if (fit === 0 && kept === words.length) {
            setKept(isStub(lines[0] ?? "") ? NOT_DRAWN : FIRST_WORD_TOO_LONG);
            return;
          }
          // The ellipsis can push the last word kept off its line.
          setKept(Math.min(fit, kept - 1));
        }}
        style={blockType(type.size, type.line, scale)}
      >
        {kept <= 0 || kept === words.length ? text : cutTitle(words, kept)}
      </Text>
    </View>
  );
}

/**
 * The time line: the time first, and values that don't fit beside it drop
 * out. A range too wide for the block shows its start alone, as the web
 * does, and no time where even that doesn't fit: iOS would cut it mid-time.
 */
function BlockTimeRow({
  children,
  clockTime = false,
  end,
  line = TIME_PT,
  meta,
  scale,
  start,
}: {
  children: ReactNode;
  clockTime?: boolean;
  end?: Temporal.ZonedDateTime;
  line?: number;
  meta: string;
  scale: number;
  start: Temporal.ZonedDateTime;
}) {
  const forms = [
    clockTime
      ? formatClockTime(start)
      : start.toLocaleString(undefined, { hour: "numeric", minute: "2-digit" }),
  ];
  if (end) {
    // An overnight range keeps AM/PM (and dates when it needs them).
    forms.unshift(
      clockTime && start.toPlainDate().equals(end.toPlainDate())
        ? formatClockRange(start, end)
        : formatTimeRange(start, end)
    );
  }
  // The first of `forms` laid out on one line; the row hides a second.
  const [form, setForm] = useState(0);
  const text = forms[form];
  const content = (
    <>
      {text === undefined ? null : (
        // Clipped as the title is (`BlockTitle`), so a second line is laid
        // out and counted.
        <View
          className="max-w-full"
          style={{ maxHeight: line * scale, overflow: "scroll" }}
        >
          <Text
            allowFontScaling={false}
            className={meta}
            onTextLayout={({ nativeEvent }) => {
              if (nativeEvent.lines.length > 1) {
                setForm(form + 1);
              }
            }}
            style={blockType(10, line, scale)}
          >
            {text}
          </Text>
        </View>
      )}
      {children}
    </>
  );
  // Beside a title, details drop out with the time that precedes them.
  if (!end) {
    return text === undefined ? null : content;
  }
  return (
    <View
      className="flex-row flex-wrap items-center gap-x-1 overflow-hidden"
      style={{ height: line * scale }}
    >
      {content}
    </View>
  );
}

/**
 * A block's details on a line that wraps onto a hidden second line, so
 * whatever doesn't fit drops out whole, in order, leaving no gap. A place's
 * icon and name are separate items, so the icon stays when only it fits;
 * a detail that needs its label is one item, shown whole or not at all. A
 * detail with a short value (a workout's strain) shows the icon and value.
 */
function inlineDetails(
  details: BlockDetail[],
  meta: string,
  scale: number,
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

/** One array for every block, so a block without details isn't drawn again. */
const NO_DETAILS: BlockDetail[] = [];

/**
 * Title, then the time once there's room, then details on long blocks, and
 * a task's description in the whole lines left.
 */
function BlockText({
  carried = false,
  description,
  details = NO_DETAILS,
  end,
  minutes,
  room,
  sides,
  start,
  struck,
  tight,
  title,
  width,
}: BlockTextProps) {
  const widths = blockWidths(width);
  const { clockTime, narrow, wide } = widths;
  // Secondary text at AA contrast on every Google color in both themes.
  const { isDarkColorScheme } = useColorScheme();
  const meta = isDarkColorScheme ? "text-foreground/70" : "text-foreground/80";
  const calendarScale = Math.min(
    useCalendarTextScale() * (wide ? WIDE_TYPE_SCALE : 1),
    MAX_CALENDAR_TEXT_SCALE
  );
  // A block whose height bounds it to one line grows that line only as far
  // as its room, so the line is never clipped or covered.
  const type = titleType(tight, widths);
  const { line } = type;
  const scale =
    room === undefined
      ? calendarScale
      : Math.min(calendarScale, Math.max(1, room / line));
  // Short blocks keep one line, unless narrow: then the title takes the
  // lines (titleLines) and the time is left out.
  const isShort =
    !narrow && minutes < minutesFor(TITLE_ONLY_MINUTES, 14 + TIME_PT, scale);
  const maxTitleLines = isShort
    ? 1
    : Math.min(
        titleLines(minutes, type, scale),
        width < CAPPED_TITLE_BLOCK_PT
          ? CAPPED_TITLE_LINES
          : Number.POSITIVE_INFINITY
      );
  const fitKey = [
    title,
    maxTitleLines,
    width,
    sides,
    scale,
    tight,
    isShort,
  ].join("\n");
  const keptKey = carried ? undefined : fitKey;
  // Until the title is laid out, assume it takes its lines up to three,
  // which few titles pass, so the time under it rarely shows a frame late.
  const [titleLineCount, setTitleLineCount] = useState(
    () => keptTitleFit(keptKey)?.lines ?? Math.min(maxTitleLines, 3)
  );
  const titleCount = Math.min(titleLineCount, maxTitleLines);
  const titlePt = titleCount * 14;
  // Under the title's lines: the time line, then a detail line (13pt and a
  // 2pt gap), where there is room for each.
  const fitsRest =
    !(isShort || narrow) &&
    minutes >= minutesFor(TITLE_ONLY_MINUTES, titlePt + TIME_PT, scale);
  const showsDetails =
    minutes >= minutesFor(DETAILS_MINUTES, titlePt + TIME_PT + ROW_PT, scale);
  const rest = fitBlockRest({
    detailCount: showsDetails ? details.length : 0,
    // What's left under the title and time (minutes are points).
    roomPt: minutes - BLOCK_CHROME_PT - (titlePt + TIME_PT) * scale,
    scale,
  });
  return (
    <WholeLines
      lines={{
        ...rest,
        hasTime: fitsRest,
        scale,
        titleLinePt: line,
        titleLines: titleCount,
      }}
    >
      {/* Short blocks keep one line: the time and details wrap onto a
          hidden second line when they don't fit beside the whole title. */}
      <View
        className={`flex-row items-center gap-x-1 ${isShort ? "flex-wrap overflow-hidden" : ""}`}
        style={isShort ? { height: line * scale } : undefined}
      >
        <BlockTitle
          fitKey={keptKey}
          // The words that fit are found again for another title or room.
          key={fitKey}
          maxLines={maxTitleLines}
          oneLine={isShort}
          onLines={maxTitleLines > 1 ? setTitleLineCount : undefined}
          scale={scale}
          struck={struck}
          title={title}
          type={type}
        />
        {isShort ? (
          <BlockTimeRow
            key={`${start.epochMilliseconds}\n${width}\n${scale}`}
            line={line}
            meta={meta}
            scale={scale}
            start={start}
          >
            {/* Share the title's line so the edge of a thin block cuts nothing off. */}
            {inlineDetails(details, meta, scale, line)}
          </BlockTimeRow>
        ) : null}
      </View>
      {fitsRest ? (
        <BlockTimeRow
          clockTime={clockTime}
          end={end}
          // Which form fits is found again for another time or room.
          key={`${start.epochMilliseconds}\n${end.epochMilliseconds}\n${width}\n${scale}`}
          meta={meta}
          scale={scale}
          start={start}
        >
          {showsDetails ? null : inlineDetails(details, meta, scale, TIME_PT)}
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

/** The room pinned text has where it is (`pinnedTextRoom`). */
const PinnedRoomContext = createContext<SharedValue<number | null> | null>(
  null
);

function WholeLines({
  children,
  lines,
}: {
  children: ReactNode;
  lines: Parameters<typeof lineBottoms>[0];
}) {
  const room = use(PinnedRoomContext);
  return room ? (
    <ClippedLines bottoms={lineBottoms(lines)} room={room}>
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
  const hoursTop = use(HoursTopContext);
  const pinnedTop = useDerivedValue(() =>
    hoursTop ? pinnedTextTop(hoursTop.get() - top, spans, PINNED_TEXT_PT) : 0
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
 * a bar. An invitation not accepted is drawn as Google Calendar draws it:
 * hollow, dashed for "maybe", faint and struck through once declined.
 */
export function useEventSurface(
  color: string | undefined,
  reply?: EventReply | null
) {
  const { isDarkColorScheme } = useColorScheme();
  const theme = isDarkColorScheme ? THEME.dark : THEME.light;
  const base = color ?? theme.foreground;
  const tint = (dark: number, light: number) =>
    isDarkColorScheme
      ? darkColor(base, dark)
      : mixColor(base, theme.background, light);
  const hollow = reply != null && reply !== "accepted";
  const declined = reply === "declined";
  const bar = isDarkColorScheme ? base : mixColor(base, theme.foreground, 0.55);
  return {
    bar,
    border: hollow
      ? mixColor(base, theme.background, declined ? 0.45 : 0.9)
      : tint(0.45, 0.55),
    dashed: reply === "tentative",
    declined,
    fill: hollow ? theme.background : tint(0.34, 0.4),
    /** A task's checkbox or dot: grey when no tag gives it a color. */
    mark: color ? bar : theme.mutedForeground,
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
  compact,
  continuesAfter = false,
  continuesBefore = false,
  covered = false,
  cutTop = false,
  surface,
  tight = false,
  widths,
}: {
  children: ReactNode;
  /** Center one line vertically, for short blocks and the all-day row. */
  compact: boolean;
  /** An all-day bar that goes on past its page: that end is square and open. */
  continuesAfter?: boolean;
  continuesBefore?: boolean;
  /** Something is drawn over the block's lower part: keep text at the top. */
  covered?: boolean;
  /** Drawn from later than its start: its top is square and open. */
  cutTop?: boolean;
  /** No top padding, for the tight title line. */
  tight?: boolean;
  surface: ReturnType<typeof useEventSurface>;
  widths: { narrow: boolean; slim: boolean };
}) {
  return (
    <View
      className={`h-full flex-row overflow-hidden rounded-[5px] ${continuesBefore ? "rounded-l-none border-l-0" : ""} ${continuesAfter ? "rounded-r-none border-r-0" : ""} ${cutTop ? "rounded-t-none border-t-0" : ""}`}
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
        className={`min-w-0 flex-1 ${sidePadding(widths, "px-1.5")} ${compact && !covered ? "justify-center" : ""} ${compact && covered && !tight ? "pt-0.5" : ""} ${blockPadding(compact, widths.narrow)}`}
      >
        {children}
      </View>
    </View>
  );
}

export const LIFTED_RIM_DARK = mixColor(
  THEME.dark.foreground,
  THEME.dark.background,
  0.6
);

/**
 * Inside the block, so the steps of a drag, which move the whole block,
 * aren't eased. A black shadow can't be seen on the dark page, so there
 * the card also has a light rim.
 */
export function LiftedCard({
  children,
  className = "bg-background h-full rounded-[5px]",
  lifted,
  pointerEvents,
}: {
  children: ReactNode;
  /** The card's shape and colour; a list's row passes its own. */
  className?: string;
  lifted: boolean;
  pointerEvents?: "none";
}) {
  const reducedMotion = useReducedMotion();
  const { isDarkColorScheme } = useColorScheme();
  return (
    <Animated.View
      // The card's own shape in the page colour, which the block has under
      // it anyway: iOS draws a shadow from a solid layer cheaply.
      className={className}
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

export const LIFTED_Z_INDEX = 1000;
export const LIFTED_OPACITY = 0.9;
/** Room for the tag's longest range, "12:45 AM – 12:45 PM", past a narrow block. */
const DRAG_TIME_TAG_WIDTH_PT = 160;
/**
 * A handle takes touches this far into the block and out of it; no further
 * in than a third of a short block, whose body still has to take a hold.
 */
const HANDLE_TOUCH_INSIDE_PT = 12;
const HANDLE_TOUCH_OUTSIDE_PT = 20;
const HANDLE_BAR_PT = 6;

const NOT_RESIZED = { lengthen: 0, minutes: 0 };
const NOT_DRAGGED: Pick<BlockDrag, "endMinutes" | "row" | "startMinutes"> = {
  endMinutes: 0,
  row: { row: { height: 0, left: 0, top: 0, width: 0 }, rowDay: 0 },
  startMinutes: 0,
};

const AnimatedPressable = createAnimatedComponent(Pressable);

export interface BlockDrag {
  carry: Omit<Carry, "hours">;
  /** The edges that have a handle. */
  edges: BlockEdge[];
  /** Minutes from midnight to the block's bottom on its day. */
  endMinutes: number;
  /** Held, or held and let go where it was. */
  lifted: boolean;
  /** In the workspace, its menu, which a block let go where it was shows. */
  menu?: BlockMenuSpec;
  /**
   * `change` is null when the drag changed nothing. A changed block stays
   * drawn as it was dropped until its save draws it there (as a new block:
   * its key has its times). `putBack` is for a change that isn't saved.
   */
  onEnd: (change: BlockChange | null, putBack: () => void) => void;
  /** A finger picked the block up, by a hold or by its handle. */
  onHold: () => void;
  /** Its bar while it is carried in the all-day row; see `Grab`. */
  row: Pick<Grab, "row" | "rowDay">;
  /** Minutes from midnight to the block's top on its day. */
  startMinutes: number;
}

/**
 * What a handle has changed (`resized`) is kept from the touch until it is
 * put back or the save redraws the block.
 */
function useBlockDrag(
  drag: BlockDrag | undefined,
  position: BlockPosition,
  times: Pick<BlockTextProps, "end" | "minutes" | "start">
) {
  const placement = positionStyle(position);
  const { hourHeight, minHeight = 0 } = position;
  const session = useGridDrag();
  const menu = useCardMenu(drag?.menu, drag?.onEnd);
  const [resized, setResized] = useState<BlockChange | null>(null);
  const { endMinutes, row, startMinutes } = drag ?? NOT_DRAGGED;
  const taken = {
    endMinutes,
    fromRow: false,
    height: placement.height,
    hours: {
      height: Math.max(placement.height, minHeight),
      left: placement.left,
      width: placement.width,
    },
    minHeight,
    row: row.row,
    rowDay: row.rowDay,
    startMinutes,
  };
  const carried = useCarryGesture({
    carry: drag && {
      ...drag.carry,
      hours: { height: taken.hours.height, minHeight, width: placement.width },
    },
    onEnd: menu.onCarryEnd,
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
  const holdHandle = () => {
    session.listen({
      onDrop: (next, canceled) => {
        const putBack = () => session.undo(() => setResized(null));
        const { end, start } = changedTimes(times.start, times.end, next);
        // A handle moves by elapsed minutes. Across a clock change it can
        // take away the whole block or move its start onto another day.
        const isInvalid =
          end.epochMilliseconds <= start.epochMilliseconds ||
          !start.toPlainDate().equals(times.start.toPlainDate());
        const dropped =
          canceled || next.lengthen === 0 || isInvalid ? null : next;
        setResized(dropped);
        if (isInvalid) {
          putBack();
        }
        latestDrag.current?.onEnd(dropped, putBack);
      },
      onStep: (next) => {
        selectionHaptic();
        setResized(next);
      },
    });
    setResized(unmoved(taken));
    drag?.onHold();
  };
  const lifted = drag?.lifted ?? false;
  const { lengthen, minutes } = resized ?? NOT_RESIZED;
  const top = position.top + (minutes * hourHeight) / 60;
  const height = resizedHeight(
    placement.height,
    minHeight,
    lengthen,
    hourHeight
  );
  const shown = resized ? changedTimes(times.start, times.end, resized) : times;
  const liftedParts = drag?.lifted && {
    blockHeight: height,
    // While its menu is open the block shows no handles: Resize gives them.
    handles: menu.isOpen
      ? []
      : drag.edges.map((edge): ResizeHandleProps => ({
          blockHeight: height,
          edge,
          onGrab: (at, blockLeft) => {
            "worklet";
            if (
              session.grab(
                { ...taken, by: carried.by, part: edge },
                at,
                blockLeft - placement.left
              )
            ) {
              scheduleOnRN(holdHandle);
            }
          },
        })),
    label: formatTimeRange(shown.start, shown.end),
    top,
  };
  return {
    card: {
      end: shown.end,
      height,
      lifted,
      minutes: times.minutes + lengthen,
      start: shown.start,
      top,
      width: placement.width,
    },
    liftedParts,
    menu,
    pan: carried.pan,
    placement: { ...placement, height },
    style: [
      drag && (lifted || resized)
        ? { opacity: lifted ? LIFTED_OPACITY : 1, zIndex: LIFTED_Z_INDEX }
        : null,
      // Not while it is only lifted: the session follows the block held
      // next, and this one would take that one's height.
      resized ? session.style : null,
      // The carry layer draws it meanwhile.
      carried.carried ? { opacity: 0 } : null,
    ],
  };
}

/** In the workspace, letting a block go unchanged opens its menu. */
export function useCardMenu(
  spec: BlockMenuSpec | undefined,
  onEnd: CarryEnd | undefined
) {
  const ref = useRef<BlockMenuHandle>(null);
  const [isOpen, setIsOpen] = useState(false);
  const onCarryEnd: CarryEnd = (change, putBack, rowDay) => {
    onEnd?.(change, putBack, rowDay);
    if (change === null && spec) {
      setIsOpen(true);
      ref.current?.present().catch(() => setIsOpen(false));
    }
  };
  return { close: () => setIsOpen(false), isOpen, onCarryEnd, ref, spec };
}

/** A block's card in its menu (`useCardMenu`), which a secondary click opens too. */
export function CardMenu({
  children,
  menu: { close, ref, spec },
}: {
  children: ReactElement;
  menu: ReturnType<typeof useCardMenu>;
}) {
  if (!spec) {
    return children;
  }
  const putDown = () => {
    close();
    spec.putDown();
  };
  return (
    <BlockMenu
      items={spec.items}
      onDismiss={putDown}
      onSelect={(id) => {
        putDown();
        spec.items.find((item) => item.id === id)?.run();
      }}
      ref={ref}
      title={spec.title}
    >
      {children}
    </BlockMenu>
  );
}

interface CardProps
  extends
    CardFit,
    Pick<
      BlockTextProps,
      "carried" | "details" | "end" | "minutes" | "start" | "title" | "width"
    > {
  /** Without one a task is a plain card. */
  color: string | undefined;
  cutTop?: boolean;
  height: number;
  lifted: boolean;
  /** The card's top, in points from midnight, for its pinned text. */
  top: number;
}

interface EventCardProps extends CardProps {
  /** The user's answer, when the event is one they were invited to. */
  reply?: EventReply | null;
}

export function EventCard({
  carried,
  color,
  cutTop,
  details,
  end,
  height,
  lifted,
  minutes,
  reply,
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
    <LiftedCard lifted={lifted} pointerEvents="none">
      <Surface
        compact={textMinutes < COMPACT_MINUTES}
        covered={textMinutes < drawn}
        cutTop={cutTop}
        surface={surface}
        tight={isTight(textMinutes)}
        widths={widths}
      >
        <PinnedText
          className={`min-w-0 flex-1 ${surface.declined ? "opacity-60" : ""}`}
          spans={fit.clearSpans}
          top={top}
        >
          <BlockText
            carried={carried}
            details={details}
            end={end}
            minutes={textMinutes}
            room={textRoom(textMinutes, drawn, height)}
            // A declined event has no colour bar.
            sides={surface.declined ? "event" : "event, bar"}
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
  extends
    BlockPosition,
    Omit<EventCardProps, "height" | "lifted" | "top" | "width"> {
  drag?: BlockDrag;
  onPress: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
}

/** A block kept pressed while the page it opened slides in. */
const HELD = { opacity: 0.8 };

/** A timed Google event, or a workout, on the grid. */
export function EventBlock({
  drag,
  end,
  minutes,
  onPress,
  onPressIn,
  onPressOut,
  start,
  ...rest
}: EventBlockProps) {
  const dragged = useBlockDrag(drag, rest, { end, minutes, start });
  const held = useHeldPress();
  return (
    <GestureDetector gesture={dragged.pan}>
      <AnimatedPressable
        accessibilityLabel={describeBlock(rest.title, start, end, rest.details)}
        accessibilityRole="button"
        // The background ring keeps whatever is underneath from showing
        // through the gap between side-by-side blocks.
        className={`bg-background absolute rounded-md p-px active:opacity-80 ${rest.cutTop ? "rounded-t-none" : ""}`}
        hitSlop={rest.hitSlop}
        onPress={(event) => {
          event.stopPropagation();
          held.hold();
          onPress();
        }}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onTouchStart={dragged.liftedParts ? keepLifted : undefined}
        // Held in the style: an opacity class here never reached the screen.
        style={[dragged.placement, held.isHeld && HELD, dragged.style]}
      >
        <CardMenu menu={dragged.menu}>
          <EventCard {...rest} {...dragged.card} />
        </CardMenu>
        {dragged.liftedParts ? <LiftedParts {...dragged.liftedParts} /> : null}
      </AnimatedPressable>
    </GestureDetector>
  );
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
      // The row stretches it: without a limit, a touch anywhere down a long
      // block's left edge marks the task done.
      className="max-h-5"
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

export function taskCardStyle(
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

interface TaskCardProps extends CardProps, Pick<BlockTextProps, "description"> {
  done: boolean;
  onToggleDone: () => void;
  /** A split task's block that ended without being marked worked: drawn as a draft of the work. */
  unmarked?: boolean;
  /** For a split task's block, what its checkbox says in place of `done`. */
  worked?: boolean;
}

export function TaskCard({
  carried,
  color,
  cutTop,
  description,
  details,
  done,
  end,
  height,
  lifted,
  minutes,
  onToggleDone,
  start,
  title,
  top,
  unmarked,
  width,
  worked,
  ...fit
}: TaskCardProps) {
  const { drawn, text: textMinutes } = shownMinutes(minutes, fit);
  const compact = textMinutes < COMPACT_MINUTES;
  const isCovered = textMinutes < drawn;
  const tight = isTight(textMinutes);
  const surface = useEventSurface(color);
  const widths = blockWidths(width);
  const { narrow } = widths;
  return (
    <LiftedCard lifted={lifted}>
      <View
        className={`h-full flex-row gap-1 overflow-hidden rounded-[5px] border ${cutTop ? "rounded-t-none border-t-0" : ""} ${sidePadding(widths, "px-1")} ${color ? "" : "border-foreground/20 bg-card"} ${compact && !isCovered ? "items-center" : ""} ${compact && isCovered && !tight ? "pt-0.5" : ""} ${blockPadding(compact, narrow)}`}
        style={[
          taskCardStyle(color, surface),
          // iOS draws a dashed border only where its sides are alike, so
          // the colour bar gives way to it.
          unmarked && {
            borderColor: surface.border,
            borderLeftColor: surface.border,
            borderLeftWidth: 1,
            borderStyle: "dashed",
          },
        ]}
      >
        <PinnedText
          className="h-full min-w-0 flex-1 flex-row gap-1"
          spans={fit.clearSpans}
          top={top}
        >
          {/* Narrow blocks give the checkbox's room to the title; done is
              in the editor. */}
          {narrow ? null : (
            <TaskCheckbox
              compact={compact}
              done={worked ?? done}
              onToggle={onToggleDone}
              tight={tight}
              title={worked === undefined ? title : `Worked: ${title}`}
            />
          )}
          {/* VoiceOver's button for the task. A touch, and VoiceOver's
              double tap, go through it to the block. */}
          <View
            accessibilityHint="Opens the task"
            accessibilityLabel={`${describeBlock(title, start, end, details)}${done ? ", done" : ""}`}
            accessibilityRole="button"
            accessible
            className={`min-w-0 flex-1 ${compact ? "" : "h-full"}`}
            pointerEvents="none"
          >
            <View className="min-w-0 flex-1">
              <BlockText
                carried={carried}
                // From an hour and a half, notes fit under the rest without
                // crowding it.
                description={textMinutes < 90 ? null : description}
                details={details}
                end={end}
                minutes={textMinutes}
                room={textRoom(textMinutes, drawn, height)}
                sides={color ? "task, bar" : "task"}
                start={start}
                struck={done}
                tight={tight}
                title={title}
                width={width}
              />
            </View>
          </View>
        </PinnedText>
      </View>
    </LiftedCard>
  );
}

interface TaskBlockProps
  extends
    BlockPosition,
    Omit<TaskCardProps, "height" | "lifted" | "top" | "width"> {
  drag: BlockDrag;
  onPress: () => void;
  onPressIn: () => void;
  onPressOut: () => void;
}

export function TaskBlock({
  done,
  drag,
  end,
  minutes,
  onPress,
  onPressIn,
  onPressOut,
  start,
  ...rest
}: TaskBlockProps) {
  const dragged = useBlockDrag(drag, rest, { end, minutes, start });
  const held = useHeldPress();
  // A done task's title stays in the text colour: muted text under the
  // block's fade fell to 2:1 against it. The checkbox and the editor are
  // sibling controls, so VoiceOver reaches both.
  return (
    <GestureDetector gesture={dragged.pan}>
      <AnimatedPressable
        accessible={false}
        className={`bg-background absolute rounded-md p-px active:opacity-80 ${rest.cutTop ? "rounded-t-none" : ""} ${done || rest.unmarked ? "opacity-75" : ""}`}
        hitSlop={rest.hitSlop}
        onPress={(event) => {
          event.stopPropagation();
          held.hold();
          onPress();
        }}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onTouchStart={dragged.liftedParts ? keepLifted : undefined}
        // Held in the style: an opacity class here never reached the screen.
        style={[dragged.placement, held.isHeld && HELD, dragged.style]}
      >
        <CardMenu menu={dragged.menu}>
          <TaskCard {...rest} done={done} {...dragged.card} />
        </CardMenu>
        {dragged.liftedParts ? <LiftedParts {...dragged.liftedParts} /> : null}
      </AnimatedPressable>
    </GestureDetector>
  );
}

/** A rail takes touches this far left of it, over the day's edge. */
const RAIL_TOUCH_LEFT_PT = 6;

export function RailBlock({
  color,
  end,
  height,
  left,
  onPress,
  onPressIn,
  onPressOut,
  start,
  title,
  top,
}: {
  color: string | undefined;
  end: Temporal.ZonedDateTime;
  height: number;
  left: number;
  onPress: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  start: Temporal.ZonedDateTime;
  title: string;
  top: number;
}) {
  const surface = useEventSurface(color);
  const held = useHeldPress();
  return (
    <Pressable
      accessibilityLabel={describeBlock(title, start, end)}
      accessibilityRole="button"
      className="absolute rounded-full active:opacity-80"
      hitSlop={{ left: RAIL_TOUCH_LEFT_PT }}
      onPress={(event) => {
        event.stopPropagation();
        held.hold();
        onPress();
      }}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        {
          backgroundColor: surface.bar,
          height,
          left,
          top,
          width: RAIL_BAR_PT,
        },
        held.isHeld && HELD,
      ]}
    />
  );
}

/** A touch on the lifted block isn't a touch elsewhere, which puts it down. */
function keepLifted(event: GestureResponderEvent) {
  event.stopPropagation();
}

/** A lifted block's time, which short and narrow blocks leave out. */
export function TimeTag({
  blockHeight,
  label,
  top,
}: {
  blockHeight: number;
  label: string;
  /** Points from midnight. An all-day bar always has its tag below. */
  top?: number;
}) {
  const { tagRoom, tagTop } = useGridDrag();
  const style = useAnimatedStyle(() => ({
    top: tagTop(top, blockHeight),
    width: DRAG_TIME_TAG_WIDTH_PT + tagRoom.get(),
  }));
  return (
    <Animated.View
      className="absolute flex-row"
      pointerEvents="none"
      style={[{ left: -DRAG_TIME_TAG_WIDTH_PT }, style]}
    >
      {/* Up to the block's start. It gives way to a tag that would run off the
          last day. */}
      <View className="shrink" style={{ width: DRAG_TIME_TAG_WIDTH_PT }} />
      <View className="bg-foreground rounded px-1">
        <Text
          className="text-background text-[11px]"
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          numberOfLines={1}
        >
          {label}
        </Text>
      </View>
    </Animated.View>
  );
}

function LiftedParts({
  blockHeight,
  handles,
  label,
  top,
}: {
  blockHeight: number;
  handles: ResizeHandleProps[];
  label: string;
  top: number;
}) {
  return (
    <>
      <TimeTag blockHeight={blockHeight} label={label} top={top} />
      {handles.map((handle) => (
        <ResizeHandle key={handle.edge} {...handle} />
      ))}
    </>
  );
}

interface ResizeHandleProps {
  blockHeight: number;
  edge: BlockEdge;
  /** A finger took the handle at `at`; both in window points. A worklet. */
  onGrab: (at: { x: number; y: number }, blockLeft: number) => void;
}

function ResizeHandle({ blockHeight, edge, onGrab }: ResizeHandleProps) {
  const session = useGridDrag();
  const pan = usePanGesture({
    // As the finger lands: before the grid's scroll takes the touch, and
    // before a finger that rests here first picks the block up.
    activateAfterLongPress: 1,
    maxPointers: 1,
    onActivate: (event) => {
      "worklet";
      onGrab(
        { x: event.absoluteX, y: event.absoluteY },
        event.absoluteX - event.x
      );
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

export function AllDayBlock({
  color,
  continuesAfter,
  continuesBefore,
  onPress,
  reply,
  title,
  width,
}: {
  color: string | undefined;
  continuesAfter: boolean;
  continuesBefore: boolean;
  onPress: () => void;
  reply: EventReply | null;
  title: string;
  /** The bar's width: one of the week's days sets its title smaller. */
  width: number;
}) {
  const surface = useEventSurface(color, reply);
  const widths = blockWidths(width);
  const scale = useCalendarTextScale();
  const held = useHeldPress();
  return (
    <Pressable
      accessibilityLabel={`${title}, all day`}
      accessibilityRole="button"
      className={held.isHeld ? "opacity-80" : "active:opacity-80"}
      onPress={() => {
        held.hold();
        onPress();
      }}
      style={{ height: ALL_DAY_BAR_PT * scale }}
    >
      <Surface
        compact
        continuesAfter={continuesAfter}
        continuesBefore={continuesBefore}
        surface={surface}
        widths={widths}
      >
        <Text
          className={`font-sans-medium text-foreground leading-[13px] ${widths.slim ? "text-[9px]" : "text-[10px]"} ${surface.declined ? "line-through opacity-60" : ""}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          numberOfLines={1}
        >
          {title}
        </Text>
      </Surface>
    </Pressable>
  );
}

/** A task in a bar too narrow for a separate tap target. */
export function TaskMark({ color, done }: { color: string; done: boolean }) {
  return (
    <View
      className="size-[7px] self-center rounded-[2px] border"
      style={{ borderColor: color, backgroundColor: done ? color : undefined }}
    />
  );
}

export function useTaskMarkColor(task: Task) {
  return useEventSurface(taskTagSwatch(task.tags)).mark;
}

export function AllDayTaskBlock({
  color,
  done,
  onPress,
  onToggleDone,
  title,
  width,
}: {
  color: string | undefined;
  done: boolean;
  onPress: () => void;
  onToggleDone: () => void;
  title: string;
  width: number;
}) {
  const surface = useEventSurface(color);
  const scale = useCalendarTextScale();
  const held = useHeldPress();
  const widths = blockWidths(width);
  return (
    <View
      className={`flex-row items-center gap-1 overflow-hidden rounded-[5px] border ${color ? "" : "border-foreground/20 bg-card"} ${sidePadding(widths, "px-1")} ${done ? "opacity-75" : ""}`}
      style={[
        { height: ALL_DAY_BAR_PT * scale },
        color && widths.slim
          ? { backgroundColor: surface.fill, borderColor: surface.border }
          : taskCardStyle(color, surface),
      ]}
    >
      {widths.slim ? null : (
        <TaskCheckbox
          compact
          done={done}
          onToggle={onToggleDone}
          tight
          title={title}
        />
      )}
      <Pressable
        accessibilityHint="Opens the task"
        accessibilityLabel={`${title}, task, no time set${done ? ", done" : ""}`}
        accessibilityRole="button"
        className={`h-full min-w-0 flex-1 flex-row items-center gap-0.5 ${held.isHeld ? "opacity-80" : "active:opacity-80"}`}
        onPress={() => {
          held.hold();
          onPress();
        }}
      >
        {widths.slim ? <TaskMark color={surface.mark} done={done} /> : null}
        <Text
          className={`font-sans-medium text-foreground min-w-0 flex-1 leading-[13px] ${widths.slim ? "text-[9px]" : "text-[10px]"} ${done ? "line-through" : ""}`}
          maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
          numberOfLines={1}
        >
          {title}
        </Text>
      </Pressable>
    </View>
  );
}
