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
 * has, so the tile always stands for something.
 */
export function shownColumns({
  columns,
  scale,
  width,
}: {
  columns: number;
  scale: number;
  width: number;
}): number {
  const readable = NARROW_CHROME_PT + READABLE_TITLE_PT * scale;
  if (columns <= 1 || width / columns >= readable) {
    return columns;
  }
  const fit = Math.floor((width - MORE_TILE_PT) / readable);
  return Math.max(1, Math.min(columns - 1, fit));
}
