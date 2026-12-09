import { Text } from "react-native";
import { useIsWorkspace } from "@/lib/layout";
import { matchParts } from "@/lib/match-parts";

const ENDS_IN_WORD = /[\p{L}\p{N}]$/u;

/**
 * `text` with the parts a search matched marked, for a search result. Goes
 * inside a `Text`, which gives it its face, its size and the colour of the
 * rest; with no search it is the text alone. In the workspace the match is
 * set bold in the text colour: a tint behind it was drawn about half a
 * letter left of the match in a task's title ("Refacto▮r"). There, a search
 * is marked only where a word starts with it: "de" marked "sli**de**s" as
 * well as "**de**sign", and every "r" in a row's title and tags was bold.
 * Where no word does ("Meal prep" for "r"), the first match is marked, so a
 * row found shows why; for one letter only in a title, not in a tag or a
 * detail ("Work", "Side project"), which speckled every row. The phone
 * keeps the tint, as its layout must not change.
 */
export function MatchText({
  isTitle = false,
  search,
  text,
}: {
  /** A row's title, which marks a match inside a word where it has to. */
  isTitle?: boolean;
  search: string;
  text: string;
}) {
  const isWorkspace = useIsWorkspace();
  const matchClass = isWorkspace
    ? "font-sans-bold text-foreground"
    : "bg-foreground/15 text-foreground";
  const isLetter = search.trim().length === 1;
  const parts = matchParts(text, search);
  const startsWord = (index: number) =>
    !ENDS_IN_WORD.test(parts[index - 1]?.text ?? "");
  const firstOnly =
    isWorkspace &&
    (isTitle || !isLetter) &&
    !parts.some((part, index) => part.isMatch && startsWord(index));
  const first = parts.findIndex((part) => part.isMatch);
  return parts.map((part, index) =>
    part.isMatch &&
    (!isWorkspace || startsWord(index) || (firstOnly && index === first)) ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts have no identity but their place
      <Text className={matchClass} key={index}>
        {part.text}
      </Text>
    ) : (
      part.text
    )
  );
}
