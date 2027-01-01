// The order of the model's B/I pairs must match training/model/features.py.
export const BIO_LABELS = ["T", "D", "S", "U", "R", "M", "G", "F"] as const;
// Markup also labels links, which are found separately (training/SPEC.md).
const LABELS = [...BIO_LABELS, "L"] as const;
export type Label = (typeof LABELS)[number];

export interface Span {
  end: number;
  label: Label;
  start: number;
  text: string;
}

/** `span` without the text from `start` to `end`, as the pieces either side. */
export function without(span: Span, start: number, end: number): Span[] {
  if (end <= span.start || start >= span.end) {
    return [span];
  }
  const piece = (from: number, to: number): Span[] => {
    const raw = span.text.slice(from - span.start, to - span.start);
    const text = raw.trim();
    if (!text) {
      return [];
    }
    const lead = raw.length - raw.trimStart().length;
    return [
      { ...span, end: from + lead + text.length, start: from + lead, text },
    ];
  };
  return [
    ...piece(span.start, Math.max(span.start, start)),
    ...piece(Math.min(span.end, end), span.end),
  ];
}

export class MarkupError extends Error {
  override name = "MarkupError";
}

const labelOf = (mark: string | undefined) =>
  LABELS.find((label) => label === mark);

/**
 * Parse inline markup ("[F:remind me to] [T:call mom] [S:tmrw]") into the
 * plain text and its spans, preserving unlabelled text. Throws MarkupError
 * on malformed markup.
 */
export function parseMarkup(marked: string): { spans: Span[]; text: string } {
  let text = "";
  const spans: Span[] = [];
  let index = 0;
  while (index < marked.length) {
    const char = marked[index];
    if (char === "]") {
      throw new MarkupError(`Unmatched "]" at ${index}`);
    }
    if (char !== "[") {
      text += char;
      index += 1;
      continue;
    }
    const label = labelOf(marked[index + 1]);
    if (!label || marked[index + 2] !== ":") {
      throw new MarkupError(`Bad span opening at ${index}`);
    }
    const close = marked.indexOf("]", index + 3);
    const inner = marked.slice(index + 3, close);
    if (close === -1 || inner.includes("[")) {
      throw new MarkupError(`Unclosed or nested span at ${index}`);
    }
    if (!inner.trim() || inner !== inner.trim()) {
      throw new MarkupError(`Empty or padded span "${inner}"`);
    }
    spans.push({
      end: text.length + inner.length,
      label,
      start: text.length,
      text: inner,
    });
    text += inner;
    index = close + 1;
  }
  return { spans, text };
}

/** Inverse of parseMarkup. Spans must be sorted and not overlap. */
export function toMarkup(text: string, spans: Span[]): string {
  let result = "";
  let index = 0;
  for (const span of spans) {
    result += `${text.slice(index, span.start)}[${span.label}:${text.slice(span.start, span.end)}]`;
    index = span.end;
  }
  return result + text.slice(index);
}
