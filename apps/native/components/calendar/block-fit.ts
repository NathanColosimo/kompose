import { hyphenateSync } from "hyphen/en-us";

/** The time line under a title. */
export const TIME_PT = 13;
/** Points a detail row takes: its 2pt top margin and a 13pt line. */
export const ROW_PT = 2 + 13;
/** A description line is 13pt; the first also has a 2pt top margin. */
const DESCRIPTION_LINE_PT = 13;
const DESCRIPTION_GAP_PT = 2;

/**
 * How much of a tall block's lower part fits: whole detail rows in order,
 * then whole description lines. `roomPt` is the height left under the
 * title and time (points at the default text size times `scale`), so
 * nothing shows cut in half.
 */
export function fitBlockRest({
  detailCount,
  roomPt,
  scale,
}: {
  detailCount: number;
  roomPt: number;
  scale: number;
}): { descriptionLines: number; rows: number } {
  const row = ROW_PT * scale;
  const rows = Math.max(0, Math.min(detailCount, Math.floor(roomPt / row)));
  const left = roomPt - rows * row - DESCRIPTION_GAP_PT * scale;
  // A row that didn't fit leaves the description out, so the rows stay in order.
  const descriptionLines =
    rows < detailCount
      ? 0
      : Math.max(0, Math.floor(left / (DESCRIPTION_LINE_PT * scale)));
  return { descriptionLines, rows };
}

/** The bottoms of a block's lines of text, top first, in points from the text's top. */
export function lineBottoms({
  descriptionLines,
  hasTime,
  rows,
  scale,
  titleLinePt,
  titleLines,
}: {
  descriptionLines: number;
  hasTime: boolean;
  rows: number;
  scale: number;
  /** A title line's height before `scale`. */
  titleLinePt: number;
  titleLines: number;
}): number[] {
  const bottoms: number[] = [];
  let bottom = 0;
  const add = (lines: number, height: number) => {
    for (let line = 0; line < lines; line += 1) {
      bottom += height * scale;
      bottoms.push(bottom);
    }
  };
  add(titleLines, titleLinePt);
  add(hasTime ? 1 : 0, TIME_PT);
  add(rows, ROW_PT);
  bottom += DESCRIPTION_GAP_PT * scale;
  add(descriptionLines, DESCRIPTION_LINE_PT);
  return bottoms;
}

/** Never less than the first line. `bottoms` come from `lineBottoms`. */
export function wholeLinesHeight(room: number, bottoms: number[]): number {
  "worklet";
  let height = bottoms[0] ?? 0;
  for (const bottom of bottoms) {
    if (bottom <= room) {
      height = bottom;
    }
  }
  return height;
}

/** A line that ends in a space, a hyphen, a dash or a slash ends between words. */
const ENDS_BETWEEN_WORDS = /[\s\-‐–—/]$/u;
/** A hyphen, drawn, and a zero-width space after it, where iOS breaks the line. */
const SET_BREAK = "-\u200B";
/** A line that ends at a drawn hyphen: a soft hyphen, or a set break. */
const ENDS_AT_HYPHEN = /(?:\u00AD|-\u200B)$/u;
/** A line that ends inside a word, past a soft hyphen in it ("plan\u00ADn"). */
const PAST_SOFT_HYPHEN = /\u00AD[^\s\u00AD]+$/u;

/**
 * `text` with a break set at the last soft hyphen before the point where
 * iOS broke a word ("plann-", "ing" becomes "plan-", "ning"); null when
 * `lines`, as iOS laid it out, break no word so.
 */
export function breakAtSoftHyphen(
  text: string,
  lines: string[]
): string | null {
  let start = 0;
  for (const [index, line] of lines.entries()) {
    const past = PAST_SOFT_HYPHEN.exec(line);
    if (index < lines.length - 1 && past) {
      const at = start + past.index;
      return text[at] === "\u00AD"
        ? text.slice(0, at) + SET_BREAK + text.slice(at + 1)
        : null;
    }
    start += line.length;
  }
  return null;
}

const SPACES = /\s+/u;
const LAST_WORD = /\S+$/u;

/** A title's words; one, empty, when it has none. */
export function titleWords(title: string): string[] {
  return title.trim().split(SPACES);
}

function countWords(text: string): number {
  return titleWords(text).filter(Boolean).length;
}

/**
 * How many of a title's words to draw, from the lines iOS laid it out on
 * when given one line more than `maxLines`. Null when it fits as it is,
 * or "hyphenate" to retry the full title with soft hyphens.
 */
export function wholeWordsThatFit(
  lines: string[],
  maxLines: number,
  unbrokenTitle?: string
): number | "hyphenate" | null {
  let whole = "";
  for (const [index, line] of lines.slice(0, maxLines).entries()) {
    const runsOn =
      index < lines.length - 1 &&
      !ENDS_BETWEEN_WORDS.test(line) &&
      !ENDS_AT_HYPHEN.test(line);
    if (runsOn) {
      const kept = countWords(whole + line.replace(LAST_WORD, ""));
      // Try a break before dropping the first word, or a later word that
      // fits entirely within the visible lines. Only retry if text changes.
      if (
        unbrokenTitle &&
        (kept === 0 || lines.length <= maxLines) &&
        hyphenate(unbrokenTitle) !== unbrokenTitle
      ) {
        return "hyphenate";
      }
      return kept;
    }
    whole += line;
  }
  if (lines.length <= maxLines) {
    return null;
  }
  // A word broken at a hyphen onto the line out of sight isn't whole.
  return countWords(
    ENDS_AT_HYPHEN.test(whole) ? whole.replace(LAST_WORD, "") : whole
  );
}

/** Words this long or longer may be broken; shorter ones fit a narrow line. */
const MIN_BROKEN_LETTERS = 6;

/** Soft hyphens (U+00AD, drawn as "-" only at a break) where a title's long words may break. */
export function hyphenate(title: string): string {
  return hyphenateSync(title, { minWordLength: MIN_BROKEN_LETTERS });
}

/** Fewer letters than this before the ellipsis is a stub ("R…", "Sta…") that names nothing. */
const MIN_READ_LETTERS = 6;
const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]/gu;

export function isStub(firstLine: string): boolean {
  return firstLine.replace(NOT_LETTER_OR_DIGIT, "").length < MIN_READ_LETTERS;
}

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** A dash left at the end goes too: "Review — plans" is cut to "Review…". */
export function cutTitle(words: string[], count: number): string {
  const kept = words.slice(0, Math.max(count, 1));
  while (kept.length > 1 && !HAS_LETTER_OR_DIGIT.test(kept.at(-1) ?? "")) {
    kept.pop();
  }
  return `${kept.join(" ")}…`;
}

/** One 14pt line of title with space around it, as Apple Calendar gives a short event. */
const SHORT_BLOCK_PT = 22;

/**
 * `tops` are the tops of the day's blocks and `gap` the space kept between
 * two. Only the drawing grows: the block's times stay as they are.
 */
export function minBlockHeight({
  gap,
  top,
  tops,
}: {
  gap: number;
  top: number;
  tops: number[];
}): number {
  const next = Math.min(...tops.filter((other) => other > top));
  return Math.min(SHORT_BLOCK_PT, next - top - gap);
}

/** Narrower than this (side by side on a busy day), a block shows its title, not the time. */
export const NARROW_BLOCK_PT = 72;

/**
 * Narrower than this (a day of the week view), a block sets its title
 * smaller still, so a word of six letters fits a line.
 */
export const SLIM_BLOCK_PT = 48;

export const NARROW_TITLE_PT = 10;
export const SLIM_TITLE_PT = 9;

/** Beside a narrow block's title: its ring, border, colour bar and padding. */
const NARROW_CHROME_PT = 11;
/**
 * Seven letters of a narrow block's 10pt type. With the chrome, two lanes
 * side by side in a 3-day column have this on a 375pt phone.
 */
const MIN_LANE_TITLE_PT = 35;
export const MORE_BADGE_PT = { height: 16, width: 20 };

/** One at least, which a day of the week's 44pt is. `scale` is the text scale. */
export function laneCount(width: number, scale: number): number {
  return Math.max(
    1,
    Math.min(
      4,
      Math.floor(width / (NARROW_CHROME_PT + MIN_LANE_TITLE_PT * scale))
    )
  );
}

/**
 * A block longer than this that would hide others may be drawn as a rail:
 * a flight over a morning of meetings. A 3-hour summit keeps its title.
 */
export const RAIL_MINUTES = 180;
/** A rail's bar, and the room it keeps at the day's left with its gap. */
export const RAIL_BAR_PT = 4;
export const RAIL_PT = 7;

/**
 * The advance widths of the titles' face (Geist Medium), in thousandths
 * of its size, from the font file.
 */
const ADVANCES = new Map(
  [
    // oxlint-disable-next-line typescript/no-misused-spread -- each is one character
    ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-' :&,./()",
  ].map((letter, index) => [
    letter,
    [
      565, 608, 563, 608, 576, 412, 607, 591, 256, 284, 609, 282, 885, 591, 588,
      608, 608, 394, 537, 410, 586, 560, 829, 607, 553, 552, 689, 688, 713, 701,
      609, 595, 713, 716, 280, 607, 656, 583, 890, 745, 751, 657, 745, 680, 654,
      568, 694, 688, 968, 633, 594, 561, 673, 406, 630, 625, 629, 641, 604, 531,
      624, 606, 418, 186, 243, 302, 649, 213, 213, 494, 290, 290,
    ][index],
  ])
);
/** A letter not in `ADVANCES`: a wide one, so a title is never thought to fit when it doesn't. */
const OTHER_ADVANCE = 800;

export function titleTextWidth(text: string, size: number): number {
  let thousandths = 0;
  for (const letter of text) {
    thousandths += ADVANCES.get(letter) ?? OTHER_ADVANCE;
  }
  return (thousandths * size) / 1000;
}

const SOFT_HYPHEN = "\u00AD";

/**
 * Whether a lane `width` points wide shows the first word of `title`, or
 * each piece of it where it may break at a hyphen ("Quar-", "terly").
 */
export function laneTitleFits(
  title: string,
  width: number,
  scale: number
): boolean {
  if (width >= NARROW_BLOCK_PT) {
    return true;
  }
  const size =
    (width < SLIM_BLOCK_PT ? SLIM_TITLE_PT : NARROW_TITLE_PT) * scale;
  const [first = ""] = titleWords(hyphenate(title));
  const pieces = first.split(SOFT_HYPHEN);
  return pieces.every(
    (piece, index) =>
      titleTextWidth(index < pieces.length - 1 ? `${piece}-` : piece, size) <=
      width - NARROW_CHROME_PT
  );
}

interface Frame {
  bottom: number;
  top: number;
}

/** Room for a line of a slim block above a badge: 11pt and its padding. */
const BADGE_LINE_ROOM_PT = 13;
/** A badge over this much of a block's text from its top squeezes it. */
const BADGE_TEXT_COMFORT_PT = 56;

/** A badge over a block's first line: only where nothing else will do. */
const COVERS_FIRST_LINE = 1000;

function badgeCost(top: number, block: Frame): number {
  const above = top - block.top;
  // A short block's text has all of it the badge leaves at its foot.
  const comfort = Math.min(
    BADGE_TEXT_COMFORT_PT,
    block.bottom - block.top - MORE_BADGE_PT.height
  );
  return above < BADGE_LINE_ROOM_PT
    ? COVERS_FIRST_LINE
    : Math.max(0, comfort - above);
}

/**
 * Where a block's "+N" goes: between `from`, where the first block hidden
 * behind it starts, and its foot, at the earliest place that costs its
 * text least.
 */
export function badgeTop(block: Frame, from: number): number {
  const last = Math.max(block.top, block.bottom - MORE_BADGE_PT.height);
  const first = Math.min(Math.max(from, block.top), last);
  const candidates = [
    first,
    block.top + BADGE_LINE_ROOM_PT,
    block.top + BADGE_TEXT_COMFORT_PT,
    last,
  ].filter((top) => top >= first && top <= last);
  let best = first;
  let bestCost = Number.POSITIVE_INFINITY;
  for (const top of candidates) {
    const cost = badgeCost(top, block);
    if (cost < bestCost) {
      best = top;
      bestCost = cost;
    }
  }
  return best;
}

/** Undefined where the badge is too near the block's top for a line above it. */
export function textAboveBadge(block: Frame, top: number): number | undefined {
  const above = top - block.top;
  return above >= BADGE_LINE_ROOM_PT ? above : undefined;
}
