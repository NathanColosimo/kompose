import { Text } from "react-native";
import { matchParts } from "@kompose/state/match-parts";

/** Goes inside a `Text`, which gives it its face, its size and its colour. */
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
