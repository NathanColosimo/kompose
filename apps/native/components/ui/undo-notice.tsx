import ChevronRight from "lucide-react-native/icons/chevron-right";
import React from "react";
import { Keyboard, Platform, Pressable, StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { EASE_OUT, resistedDragY } from "@/lib/easing";
import { usePaneSize } from "@/lib/layout";

const ENTER = FadeInDown.duration(250).easing(EASE_OUT);
const EXIT = FadeOutDown.duration(200).easing(EASE_OUT);

export const UNDO_NOTICE_HEIGHT = 48;
const TWO_LINE_HEIGHT = 56;
const GAP = 8;
export const UNDO_NOTICE_ROOM = TWO_LINE_HEIGHT + 2 * GAP;

/** A drag this far, or a flick this fast (pt/s), puts the notice away. */
const SWIPE_PT = 60;
const SWIPE_FLICK = 500;

export interface Notice {
  detail?: string;
  message: string;
}

/** Android tells only once the keyboard has moved. */
const [SHOWS, HIDES] =
  Platform.OS === "android"
    ? (["keyboardDidShow", "keyboardDidHide"] as const)
    : (["keyboardWillShow", "keyboardWillHide"] as const);

/** With `isLeaving`, the keyboard up now is on its way down and counts as gone. */
export function useKeyboardHeight(isLeaving = false) {
  const [keyboard, setKeyboard] = React.useState(() =>
    isLeaving ? undefined : Keyboard.metrics()
  );
  const paneHeight = usePaneSize().height;
  const insets = useSafeAreaInsets();
  React.useEffect(() => {
    const shown = Keyboard.addListener(SHOWS, (event) =>
      setKeyboard(event.endCoordinates)
    );
    const hidden = Keyboard.addListener(HIDES, () => setKeyboard(undefined));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  if (!keyboard) {
    return 0;
  }
  // Android's screens end above the tab bar and the navigation bar, which
  // the keyboard covers first.
  return Platform.OS === "android"
    ? Math.max(paneHeight - insets.bottom - keyboard.screenY, 0)
    : keyboard.height;
}

export function useUndoNotice<T extends Notice>() {
  const [notice, setNotice] = React.useState<T | null>(null);
  function hide(which?: T) {
    setNotice((current) =>
      which === undefined || current === which ? null : current
    );
  }
  function show(next: T) {
    setNotice(next);
    setTimeout(() => hide(next), 4000);
  }
  return { hide, notice, show };
}

/** Takes a notice (`null` once it is gone) to draw where the host does. */
const NoticeHostContext = React.createContext<
  ((id: string, notice: React.ReactNode) => void) | null
>(null);

/**
 * Draws the notices of every screen under it in one place (`style`'s
 * column), not each over its own screen: the workspace's, over its
 * calendar, where one from the narrow sidebar has room.
 */
export function NoticeHost({
  children,
  style,
}: {
  children: React.ReactNode;
  style: { left: number; width: number };
}) {
  const [notices, setNotices] = React.useState<
    ReadonlyMap<string, React.ReactNode>
  >(new Map());
  const place = React.useCallback((id: string, notice: React.ReactNode) => {
    setNotices((current) => {
      const next = new Map(current);
      if (notice === null) {
        next.delete(id);
      } else {
        next.set(id, notice);
      }
      return next;
    });
  }, []);
  return (
    <NoticeHostContext value={place}>
      {children}
      <View
        pointerEvents="box-none"
        style={[{ bottom: 0, position: "absolute", top: 0 }, style]}
      >
        {[...notices].map(([id, notice]) => (
          <React.Fragment key={id}>{notice}</React.Fragment>
        ))}
      </View>
    </NoticeHostContext>
  );
}

/**
 * Each tab's safe area ends at the top of the tab bar, so the bottom inset
 * is the bar's height.
 */
function NoticeCard({
  isKeyboardLeaving,
  notice: { detail, message },
  onDismiss,
  onOpen,
  onUndo,
  openHint,
  undoHint,
}: {
  /** A composer just closed: the notice shows where it will rest. */
  isKeyboardLeaving?: boolean;
  notice: Notice;
  onDismiss: () => void;
  onOpen?: () => void;
  onUndo: () => void;
  openHint?: string;
  undoHint?: string;
}) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight(isKeyboardLeaving);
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
        scheduleOnRN(onDismiss);
      } else if (event.translationY > 20 || event.velocityY > SWIPE_FLICK) {
        swipeY.set(withTiming(UNDO_NOTICE_ROOM + insets.bottom, out));
        scheduleOnRN(onDismiss);
      } else {
        const back = { dampingRatio: 0.8, duration: 400 };
        swipeX.set(withSpring(0, back));
        swipeY.set(withSpring(0, back));
      }
    },
    onUpdate: (event) => {
      "worklet";
      swipeX.set(event.translationX);
      swipeY.set(resistedDragY(event.translationY));
    },
  });

  const words = (
    <>
      <View className="shrink">
        <Text className="text-foreground text-[15px]" numberOfLines={1}>
          {message}
        </Text>
        {detail ? (
          <Text className="text-muted-foreground text-[13px]" numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {onOpen ? (
        <Icon as={ChevronRight} className="text-muted-foreground" size={15} />
      ) : null}
    </>
  );
  return (
    // Entering and leaving are on the outer view, the swipe on the inner:
    // a leaving on the swiped view started from where the notice rests.
    <Animated.View
      className="absolute right-4 left-4"
      entering={ENTER}
      exiting={EXIT}
      pointerEvents="box-none"
      style={{
        bottom: Math.max(insets.bottom, keyboardHeight) + GAP,
        transitionDuration: 250,
        transitionProperty: "bottom",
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
              className="flex-1 flex-row items-center gap-1 self-stretch py-2 pl-4 active:opacity-60"
              onPress={onOpen}
            >
              {words}
            </Pressable>
          ) : (
            <View
              accessible
              className="flex-1 flex-row items-center gap-1 py-2 pl-4"
            >
              {words}
            </View>
          )}
          <Pressable
            accessibilityHint={undoHint}
            accessibilityRole="button"
            className="justify-center self-stretch px-4 active:opacity-60"
            onPress={onUndo}
            style={{ minHeight: UNDO_NOTICE_HEIGHT }}
          >
            <Text className="font-sans-medium text-foreground text-[15px]">
              Undo
            </Text>
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * `NoticeCard`, drawn where it is or, under a `NoticeHost`, where the host
 * draws notices.
 */
export function UndoNotice(props: React.ComponentProps<typeof NoticeCard>) {
  const host = React.use(NoticeHostContext);
  const id = React.useId();
  const card = <NoticeCard {...props} />;
  React.useLayoutEffect(() => {
    host?.(id, card);
  });
  React.useLayoutEffect(() => () => host?.(id, null), [host, id]);
  return host ? null : card;
}
