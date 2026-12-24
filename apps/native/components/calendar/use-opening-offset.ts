import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import { useFocusEffect } from "expo-router";
import { atom, useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import { Platform } from "react-native";
import {
  initialWindowMetrics,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { usePaneSize, useWorkspaceRole } from "@/lib/layout";
import { nowScrollTop } from "./time-grid";

/**
 * iOS's bars, under the status bar and over the home indicator. A screen is
 * told of them only once it's shown, and moving the hours then showed for
 * 0.1 s. Where these don't fit, the hours open some points off.
 */
const HEADER_PT = 54;
const TAB_BAR_PT = 49;
/** All of a Duo's header: its status bar is beside it, or at the side. */
const DUO_HEADER_PT = 82;

const noTimeAtom = atom(null);

/**
 * Keeps the hours at now, where Today puts them, until they're first seen. A
 * phone builds the calendar's tab at launch, hidden, and it can be opened
 * hours later.
 */
export function useOpeningOffset({
  gridOffset,
  hasHours,
  hourHeight,
  onSeen,
  rowsHeight,
  showsToday,
}: {
  /** Where the hours are once seen, or without today. */
  gridOffset: number;
  hasHours: boolean;
  hourHeight: number;
  onSeen: (offset: number) => void;
  /** Of the rows over the hours. */
  rowsHeight: number;
  showsToday: boolean;
}) {
  const [isUnseen, setIsUnseen] = useState(true);
  const now = useAtomValue(isUnseen ? nowZonedDateTimeAtom : noTimeAtom);
  const { height } = usePaneSize();
  const { top } = useSafeAreaInsets();
  const isDuo = top === 0 || top === DUO_HEADER_PT;
  // A folded Duo has its tabs at the side.
  const hasTabBar = useWorkspaceRole() === null && top > 0;
  // Android's pane ends above its tab bar. Told to scroll past the day's end,
  // its grid stops there and sends no event, so `scrollTop` would stay too far
  // and a block dragged then could land most of an hour off.
  const covered =
    Platform.OS === "android"
      ? 0
      : (initialWindowMetrics?.insets.bottom ?? 0) +
        (hasTabBar ? TAB_BAR_PT : 0);
  const offset =
    now && showsToday
      ? nowScrollTop(
          now.toPlainTime().since("00:00").total("hours"),
          hourHeight,
          height - (isDuo ? DUO_HEADER_PT : top + HEADER_PT) - rowsHeight,
          covered
        )
      : gridOffset;
  useFocusEffect(
    useCallback(() => {
      if (isUnseen && hasHours) {
        onSeen(offset);
        setIsUnseen(false);
      }
    }, [hasHours, isUnseen, offset, onSeen])
  );
  return { isUnseen, offset };
}
