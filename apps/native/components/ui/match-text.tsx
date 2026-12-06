import { Text } from "react-native";
import { matchParts } from "@/lib/match-parts";

/**
 * `text` with the parts a search matched tinted, for a search result. Goes
 * inside a `Text`, which gives it its face, its size and the colour of the
 * rest; with no search it is the text alone.
 */
export function MatchText({ search, text }: { search: string; text: string }) {
  return matchParts(text, search).map((part, index) =>
    part.isMatch ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts have no identity but their place
      <Text className="bg-foreground/15 text-foreground" key={index}>
        {part.text}
      </Text>
    ) : (
      part.text
    )
  );
}
