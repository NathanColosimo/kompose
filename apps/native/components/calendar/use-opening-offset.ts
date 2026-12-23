import { nowZonedDateTimeAtom } from "@kompose/state/atoms/current-date";
import { useFocusEffect } from "expo-router";
import { atom, useAtomValue } from "jotai";
import { useCallback, useState } from "react";
import {
  initialWindowMetrics,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { usePaneSize, useWorkspaceRole } from "@/lib/layout";
import { nowScrollTop } from "./time-grid";

/**
 * iOS's bars, without the status bar and the home indicator. A screen is told
 * of them only once it's shown, and moving the hours then showed for 0.1 s.
 */
const HEADER_PT = 54;
const TAB_BAR_PT = 49;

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
  const { bottom, top } = useSafeAreaInsets();
  const isTab = useWorkspaceRole() === null;
  const offset =
    now && showsToday
      ? nowScrollTop(
          now.toPlainTime().since("00:00").total("hours"),
          hourHeight,
          height - top - HEADER_PT - rowsHeight,
          isTab
            ? (initialWindowMetrics?.insets.bottom ?? 0) + TAB_BAR_PT
            : bottom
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
  return offset;
}
