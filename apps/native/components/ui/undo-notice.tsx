import type { UndoNotice as UndoTaskNotice } from "@kompose/state/undo";
import { useIsFocused } from "expo-router";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { ChevronRight } from "lucide-react-native";
import React from "react";
import {
  AccessibilityInfo,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { EASE_OUT } from "@/lib/easing";
import { useIsWorkspace } from "@/lib/layout";

const ENTER = FadeInDown.duration(250).easing(EASE_OUT);
const EXIT = FadeOutDown.duration(200).easing(EASE_OUT);
// With Reduce Motion on, Reanimated would leave these out too.
const FADE_IN = FadeIn.duration(200).reduceMotion(ReduceMotion.Never);
const FADE_OUT = FadeOut.duration(200).reduceMotion(ReduceMotion.Never);

const UNDO_NOTICE_HEIGHT = 48;
const TWO_LINE_HEIGHT = 56;
const GAP = 8;
/** Any larger, and a task's name is cut to nothing. */
const MAX_TEXT_SCALE = 1.6;
export const UNDO_NOTICE_ROOM = TWO_LINE_HEIGHT + 2 * GAP;

/** A drag this far, or a flick this fast (pt/s), puts the notice away. */
const SWIPE_PT = 60;
const SWIPE_FLICK = 500;

const NOTICE_MS = 6000;
/** To get to the Undo button takes longer. */
const VOICEOVER_NOTICE_MS = 30_000;
/** Of "Undone: …", which has nothing to press. */
const UNDONE_MS = 2500;
const ANNOUNCE_MS = 100;

interface Notice extends UndoTaskNotice {
  /** A composer just closed: the notice shows where it will rest. */
  isKeyboardLeaving?: boolean;
  onOpen?: () => void;
  openHint?: string;
  undoHint?: string;
}

/** With `isLeaving`, the keyboard up now is on its way down and counts as gone. */
export function useKeyboardHeight(isLeaving = false) {
  const [height, setHeight] = React.useState(() =>
    isLeaving ? 0 : (Keyboard.metrics()?.height ?? 0)
  );
  React.useEffect(() => {
    const shown = Keyboard.addListener("keyboardWillShow", (event) =>
      setHeight(event.endCoordinates.height)
    );
    const hidden = Keyboard.addListener("keyboardWillHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

const noticeAtom = atom<Notice | null>(null);
// The app's config, which is made before the app's own store, shows them.
const store = getDefaultStore();
let timers: ReturnType<typeof setTimeout>[] = [];

let isVoiceOverOn = false;
AccessibilityInfo.isScreenReaderEnabled().then((isOn) => {
  isVoiceOverOn = isOn;
});
AccessibilityInfo.addEventListener("screenReaderChanged", (isOn) => {
  isVoiceOverOn = isOn;
});

function place(notice: Notice | null) {
  for (const timer of timers) {
    clearTimeout(timer);
  }
  timers = [];
  store.set(noticeAtom, notice);
}

/** What was just done, with Undo. The next one takes its place. */
export const undoNotice = {
  /** Presses its Undo. False when none is shown. */
  press: () => {
    const undo = store.get(noticeAtom)?.undo;
    undo?.();
    return undo !== undefined;
  },
  /** Without `which`, whatever is shown. */
  hide: (which?: Notice) => {
    if (!which || store.get(noticeAtom) === which) {
      place(null);
    }
  },
  show: (notice: Notice) => {
    place(notice);
    let shownMs = NOTICE_MS;
    if (!(notice.undo || notice.detail)) {
      shownMs = UNDONE_MS;
    } else if (isVoiceOverOn) {
      shownMs = VOICEOVER_NOTICE_MS;
    }
    timers = [
      // Several tasks changed together each show the notice again.
      setTimeout(
        () =>
          AccessibilityInfo.announceForAccessibilityWithOptions(
            [notice.message, notice.detail, notice.undo && "Undo is available"]
              .filter(Boolean)
              .join(". "),
            { queue: true }
          ),
        ANNOUNCE_MS
      ),
    ];
    // A failed undo is offered until it's pressed or swiped away: the
    // connection can be gone for longer, and a phone has no other way to undo.
    if (!(notice.undo && notice.isFailure)) {
      timers.push(setTimeout(() => place(null), shownMs));
    }
  },
};

/**
 * Each tab's safe area ends at the top of the tab bar, so the bottom inset
 * is the bar's height.
 */
function NoticeCard({
  column,
  notice: {
    detail,
    isKeyboardLeaving,
    message,
    onOpen,
    openHint,
    undo,
    undoHint,
  },
}: {
  column: { left: number; width: number } | undefined;
  notice: Notice;
}) {
  const isStill = useReducedMotion();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight(isKeyboardLeaving);
  const dismiss = () => undoNotice.hide();
  const swipeX = useSharedValue(0);
  const swipeY = useSharedValue(0);
  const swiped = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, Math.abs(swipeX.get()) / 200),
    transform: [{ translateX: swipeX.get() }, { translateY: swipeY.get() }],
  }));
  const pan = usePanGesture({
    activeOffsetX: [-10, 10],
    activeOffsetY: [-10, 10],
    onDeactivate: (event) => {
      "worklet";
      const out = { duration: 200, easing: EASE_OUT };
      if (
        Math.abs(event.translationX) > SWIPE_PT ||
        Math.abs(event.velocityX) > SWIPE_FLICK
      ) {
        const way = (event.translationX || event.velocityX) > 0 ? 1 : -1;
        swipeX.set(withTiming(way * 400, out));
        scheduleOnRN(dismiss);
      } else if (event.translationY > 20 || event.velocityY > SWIPE_FLICK) {
        swipeY.set(withTiming(UNDO_NOTICE_ROOM + insets.bottom, out));
        scheduleOnRN(dismiss);
      } else {
        const back = { dampingRatio: 0.8, duration: 400 };
        swipeX.set(withSpring(0, back));
        swipeY.set(withSpring(0, back));
      }
    },
    onUpdate: (event) => {
      "worklet";
      swipeX.set(event.translationX);
      // Up, it gives less and less.
      swipeY.set(
        event.translationY > 0
          ? event.translationY
          : -Math.sqrt(-event.translationY)
      );
    },
  });

  const words = (
    <>
      <View className="shrink">
        <Text
          className="text-foreground text-[15px]"
          maxFontSizeMultiplier={MAX_TEXT_SCALE}
          numberOfLines={2}
        >
          {message}
        </Text>
        {detail ? (
          <Text
            className="text-muted-foreground text-[13px]"
            maxFontSizeMultiplier={MAX_TEXT_SCALE}
            numberOfLines={1}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {onOpen ? (
        <Icon
          as={ChevronRight}
          className="text-muted-foreground"
          size={15}
        />
      ) : null}
    </>
  );
  return (
    // Entering and leaving are on the outer view, the swipe on the inner:
    // a leaving on the swiped view started from where the notice rests.
    <Animated.View
      className="absolute"
      entering={isStill ? FADE_IN : ENTER}
      exiting={isStill ? FADE_OUT : EXIT}
      pointerEvents="box-none"
      style={{
        bottom: Math.max(insets.bottom, keyboardHeight) + GAP,
        transitionDuration: isStill ? 0 : 250,
        transitionProperty: "bottom",
        ...(column ?? { left: 16, right: 16 }),
      }}
    >
      <GestureDetector gesture={pan}>
        <Animated.View
          className="border-border bg-card flex-row items-center rounded-2xl shadow-lg shadow-black/20"
          style={[
            {
              borderWidth: StyleSheet.hairlineWidth,
              minHeight: detail ? TWO_LINE_HEIGHT : UNDO_NOTICE_HEIGHT,
            },
            swiped,
          ]}
        >
          {onOpen ? (
            <Pressable
              accessibilityHint={openHint}
              accessibilityLabel={[message, detail].filter(Boolean).join(", ")}
              accessibilityRole="button"
              className="flex-1 flex-row items-center gap-1 self-stretch px-4 py-2 active:opacity-60"
              onPress={onOpen}
            >
              {words}
            </Pressable>
          ) : (
            <View
              accessible
              className="flex-1 flex-row items-center gap-1 px-4 py-2"
            >
              {words}
            </View>
          )}
          {undo ? (
            <Pressable
              accessibilityHint={undoHint}
              accessibilityRole="button"
              className="justify-center self-stretch pr-4 active:opacity-60"
              hitSlop={{ left: 16 }}
              onPress={undo}
              style={{ minHeight: UNDO_NOTICE_HEIGHT }}
            >
              <Text
                className="font-sans-medium text-foreground text-[15px]"
                maxFontSizeMultiplier={MAX_TEXT_SCALE}
              >
                Undo
              </Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * What a list keeps free at its end, with no notice shown too, or its leaving
 * would move the list. The workspace's is over the calendar, not a list.
 */
export function useUndoNoticeRoom() {
  return useIsWorkspace() ? 0 : UNDO_NOTICE_HEIGHT;
}

/**
 * Drawn by each screen that sits on the tab bar or alone on a page. The
 * workspace draws one for all its columns, over the calendar (`column`).
 */
export function UndoNotice({
  column,
}: {
  column?: { left: number; width: number };
}) {
  const notice = useAtomValue(noticeAtom, { store });
  const isWorkspace = useIsWorkspace();
  return notice && isWorkspace === Boolean(column) ? (
    <NoticeCard column={column} notice={notice} />
  ) : null;
}

/**
 * For a task's page: not a notice that was up as it opened, which is about
 * another task, nor one that came with the page's own closing.
 */
export function PageUndoNotice() {
  const notice = useAtomValue(noticeAtom, { store });
  const [earlier] = React.useState(notice);
  const isFocused = useIsFocused();
  return isFocused && notice !== earlier ? <UndoNotice /> : null;
}
