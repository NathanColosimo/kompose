import createHyphenator from "hyphen";
import enUs from "hyphen/patterns/en-us";

/** The time line under a title. */
export const TIME_PT = 13;
/** Points a detail row takes: its 2pt top margin and a 13pt line. */
const ROW_PT = 2 + 13;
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

/**
 * The bottoms of a block's lines of text, top first, in points from the
 * text's top: its title's lines, its time, its detail rows and its
 * description's lines.
 */
export function lineBottoms({
  descriptionLines,
  timeLines,
  rows,
  scale,
  titleLinePt,
  titleLines,
}: {
  descriptionLines: number;
  /** The time's lines: none, one, or two for a range split at its end. */
  timeLines: number;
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
  add(timeLines, TIME_PT);
  add(rows, ROW_PT);
  bottom += DESCRIPTION_GAP_PT * scale;
  add(descriptionLines, DESCRIPTION_LINE_PT);
  return bottoms;
}

/**
 * The height that shows a block's whole lines and none in part, where the
 * text has `room` points: up to the last of `bottoms` (see `lineBottoms`)
 * within it, and never less than the first line.
 */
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

const SPACES = /\s+/u;
const LAST_WORD = /\S+$/u;

/** A title's words; one, empty, when it has none. */
export function titleWords(title: string): string[] {
  return title.trim().split(SPACES);
}

function countWords(text: string): number {
  return titleWords(text).filter(Boolean).length;
}

const ENDS_IN_LETTER = /\p{L}$/u;
const STARTS_WITH_LETTER = /^\p{L}/u;

/**
 * Whether iOS broke a word of a run-on title where English doesn't
 * hyphenate it, its lines from a title made `breakable`: a word with no
 * place to break that fits is broken at any letter ("Dentis / t"). Such a
 * title is cut after a whole word instead ("Dentist…"), as at every other
 * width. A line ends between words with its space.
 */
export function leavesScrap(lines: string[]): boolean {
  return lines
    .slice(0, -1)
    .some(
      (line, at) =>
        ENDS_IN_LETTER.test(line) &&
        STARTS_WITH_LETTER.test(lines[at + 1] ?? "")
    );
}

/** A place a word may break, drawn as nothing. */
const BREAK = "\u200B";

/** English hyphenation (Liang's patterns, as TeX's), marking with `BREAK`. */
const placeBreaks = createHyphenator(enUs, {
  hyphenChar: BREAK,
}) as createHyphenator.HyphenationFunctionSync;

/**
 * A title whose words may break only where English hyphenates them
 * ("Refac·tor cal·en·dar"): a zero-width space at each such place, and iOS
 * breaks a word at the last that fits. Left to itself it broke "Refactor"
 * as "Refact / or" (and ignores soft hyphens); broken at any letter but
 * near its ends, as "Refa / ctor".
 */
export function breakable(title: string): string {
  return placeBreaks(title);
}

/**
 * A title run on over the lines iOS laid it out on, as one text broken at
 * the same places, with a hyphen where a line ends inside a word
 * ("Refa- / ctor"), as the web hyphenates. iOS breaks at a zero-width space
 * without one. What is past the last line is kept on it, so iOS still cuts
 * it with an ellipsis. The title as it is when the lines aren't its own.
 */
export function hyphenated(lines: string[], title: string): string {
  let rest = title;
  const shown: string[] = [];
  for (const line of lines.slice(0, -1)) {
    const text = line.replaceAll(BREAK, "");
    if (!rest.startsWith(text)) {
      return title;
    }
    rest = rest.slice(text.length);
    const inWord = ENDS_IN_LETTER.test(text) && STARTS_WITH_LETTER.test(rest);
    shown.push(inWord ? `${text}-` : text.trimEnd());
  }
  return [...shown, rest].join("\n");
}

/**
 * How many of a title's words to draw, from the lines iOS laid it out on
 * when given one line more than the `maxLines` it may take. Null when it
 * fits as it is: on `maxLines` lines or fewer, with every word whole.
 * Otherwise the words on its first `maxLines` lines, up to the first word
 * too long for a line of its own, which iOS breaks across two.
 */
export function wholeWordsThatFit(
  lines: string[],
  maxLines: number
): number | null {
  let whole = "";
  for (const [index, line] of lines.slice(0, maxLines).entries()) {
    const runsOn = index < lines.length - 1 && !ENDS_BETWEEN_WORDS.test(line);
    if (runsOn) {
      return countWords(whole + line.replace(LAST_WORD, ""));
    }
    whole += line;
  }
  return lines.length > maxLines ? countWords(whole) : null;
}

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * A title cut to its first `count` words, with an ellipsis; one word at
 * least. A dash left at the end goes too: "Review — plans" is cut to
 * "Review…".
 */
export function cutTitle(words: string[], count: number): string {
  const kept = words.slice(0, Math.max(count, 1));
  while (kept.length > 1 && !HAS_LETTER_OR_DIGIT.test(kept.at(-1) ?? "")) {
    kept.pop();
  }
  return `${kept.join(" ")}…`;
}

/**
 * A short block is drawn this tall where it has the room: one 14pt line of
 * title with space around it, as Apple Calendar gives a short event.
 */
const SHORT_BLOCK_PT = 22;

/**
 * The least height a block at `top` is drawn at, however short its time:
 * `SHORT_BLOCK_PT`, or as much of it as there is above the next block to
 * start under it. `tops` are the tops of the day's blocks and `gap` the
 * space kept between two. Only the drawing grows: the block's times, and
 * so what a drag or a resize does, stay as they are.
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

/**
 * What a narrow block has beside its title: its ring, border and colour bar,
 * and its padding.
 */
const NARROW_CHROME_PT = 11;
/**
 * A title that can be read: seven letters of a narrow block's 10pt type, so
 * "Dentist" is whole and a longer word shows five letters and an ellipsis.
 * Two side by side in a 3-day column have this on a 375pt phone.
 */
const READABLE_TITLE_PT = 35;
/** The width of the "+N" tile that stands for the columns left out. */
export const MORE_TILE_PT = 28;

/**
 * How many of a group's side-by-side `columns` are drawn in `width` points.
 * All of them, while each is wide enough for a title to be read (`scale` is
 * the text scale). Otherwise as many as are, in the width left beside the
 * "+N" tile that lists the rest: one at least, and one fewer than the group
 * has, so the tile always stands for something. With `minLanePt` (the
 * workspace), a tile that would stand for one column draws that column
 * instead, its titles cut, while every lane is at least that wide.
 */
export function shownColumns({
  columns,
  minLanePt,
  scale,
  width,
}: {
  columns: number;
  minLanePt?: number;
  scale: number;
  width: number;
}): number {
  const readable = NARROW_CHROME_PT + READABLE_TITLE_PT * scale;
  if (columns <= 1 || width / columns >= readable) {
    return columns;
  }
  const fit = Math.max(
    1,
    Math.min(columns - 1, Math.floor((width - MORE_TILE_PT) / readable))
  );
  if (
    minLanePt !== undefined &&
    fit === columns - 1 &&
    width / columns >= minLanePt
  ) {
    return columns;
  }
  return fit;
}

/** The least width a block sits beside the blocks under it in; see `besideIndents`. */
export const BESIDE_MIN_PT = 120;
/** The gap between a block sat beside others and the lanes it is beside. */
const BESIDE_GAP_PT = 2;

/** One drawn block: its minutes and its place in the collision layout. */
interface StackedBlock {
  columnIndex: number;
  columnSpan: number;
  endMinutes: number;
  group: number;
  stackDepth: number;
  startMinutes: number;
  totalColumns: number;
}

/**
 * Where a deeper group starts, in points, in a day `width` wide, by group.
 * The collision layout draws a group that starts inside a long block over
 * it, a few points in (`indent` by depth), so the block's edge shows. In a
 * wide day that covered all but that edge: a 7 AM to 1 PM flight showed an
 * 8pt strip beside the morning's meetings. So a group sits beside the lanes
 * of the blocks it would cover, where that leaves it `BESIDE_MIN_PT`; and
 * a group indented by depth only where it doesn't.
 */
export function besideIndents(
  blocks: StackedBlock[],
  width: number,
  indent: (stackDepth: number) => number
): Map<number, number> {
  const indents = new Map<number, number>();
  const indentOf = (block: StackedBlock) =>
    indents.get(block.group) ?? indent(block.stackDepth);
  const rightOf = (block: StackedBlock) => {
    const left = indentOf(block);
    return (
      left +
      ((width - left) * (block.columnIndex + block.columnSpan)) /
        block.totalColumns
    );
  };
  const byDepth = [...blocks].sort(
    (a, b) => a.stackDepth - b.stackDepth || a.group - b.group
  );
  for (const block of byDepth) {
    if (block.stackDepth === 0 || indents.has(block.group)) {
      continue;
    }
    const members = blocks.filter((other) => other.group === block.group);
    const under = blocks.filter(
      (other) =>
        other.stackDepth < block.stackDepth &&
        members.some(
          (member) =>
            other.startMinutes < member.endMinutes &&
            member.startMinutes < other.endMinutes
        )
    );
    const edge = Math.max(...under.map(rightOf)) + BESIDE_GAP_PT;
    if (under.length > 0 && width - edge >= BESIDE_MIN_PT) {
      indents.set(block.group, edge);
    }
  }
  return indents;
}
