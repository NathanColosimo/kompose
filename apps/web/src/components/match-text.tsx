import { matchParts } from "@kompose/state/match-parts";

/** The text with what `search` finds marked. */
export function MatchText({ search, text }: { search: string; text: string }) {
  // Each part is keyed by where it starts in the text.
  let start = 0;
  return matchParts(text, search).map((part) => {
    const key = start;
    start += part.text.length;
    return part.isMatch ? (
      <mark
        className="bg-primary/15 text-foreground rounded-sm font-medium"
        key={key}
      >
        {part.text}
      </mark>
    ) : (
      <span key={key}>{part.text}</span>
    );
  });
}
