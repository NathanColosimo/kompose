import { resolveGoogleEventColors } from "@kompose/google-cal/colors";
import { normalizedGoogleColorsAtomFamily } from "@kompose/state/atoms/google-colors";
import type { GoogleEventSource } from "@kompose/state/day-items";
import { useAtomValue } from "jotai";

export function useEventBackground(source: GoogleEventSource) {
  const palette = useAtomValue(
    normalizedGoogleColorsAtomFamily(source.accountId)
  );
  return resolveGoogleEventColors({
    calendarBackgroundColor: source.calendarBackgroundColor,
    colorId: source.event.colorId,
    palette: palette?.event,
  }).background;
}
