import type { LucideIcon } from "lucide-react-native";
import Check from "lucide-react-native/icons/check";
import Trash2 from "lucide-react-native/icons/trash";
import Undo2 from "lucide-react-native/icons/undo-2";
import { Pressable, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { impactHaptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

export const SWIPE_ACTION_WIDTH = 72;
const SWIPE_CIRCLE = 36;
/**
 * How far across the row a full swipe goes before letting go does what it
 * says. The swipeable opens a side as wide as the row from half of it.
 */
const FULL_SWIPE = 0.5;
export const SWIPE_OPTIONS = {
  // T3 Code's spring.
  animationOptions: { damping: 26, mass: 0.7, stiffness: 330 },
  overshootFriction: 8,
};
export const BUTTON_THRESHOLD = SWIPE_ACTION_WIDTH * 0.6;

export const DELETE_ACTION = {
  className: "bg-destructive",
  icon: Trash2,
  label: "Delete",
  tint: "text-white",
};

interface SwipeProgress {
  moved: SharedValue<number>;
  opened: SharedValue<number>;
}

export function TickSwipe({
  done,
  moved,
  opened,
}: SwipeProgress & { done: boolean }) {
  return (
    <FullSwipe
      icon={done ? Undo2 : Check}
      label={done ? "Not done" : "Done"}
      moved={moved}
      opened={opened}
      side="left"
    />
  );
}

export function SwipeButtons({
  action,
  onDelete,
  opened,
}: {
  action?: { icon: LucideIcon; label: string; onPress: () => void };
  onDelete: () => void;
  opened: SharedValue<number>;
}) {
  return (
    <View className="flex-row">
      {action ? (
        <SwipeAction
          {...action}
          className="bg-foreground"
          opened={opened}
          shownBy={0.9}
          shownFrom={0.45}
          tint="text-background"
        />
      ) : null}
      <SwipeAction
        {...DELETE_ACTION}
        onPress={onDelete}
        opened={opened}
        shownBy={action ? 0.45 : 0.9}
        shownFrom={0.05}
      />
    </View>
  );
}

/** How a swipe action comes in: `shown` goes 0 to 1, `from` is its side. */
function actionEntry(shown: number, from: -1 | 1) {
  "worklet";
  return {
    opacity: shown,
    transform: [
      { translateX: from * 22 * (1 - shown) },
      { scale: 0.8 + 0.2 * shown },
    ],
  };
}

function ActionLabel({ children }: { children: string }) {
  return (
    <Text
      className="text-muted-foreground text-xs"
      maxFontSizeMultiplier={1.2}
      numberOfLines={1}
    >
      {children}
    </Text>
  );
}

/**
 * `shownFrom` and `shownBy`: how far the row's side has opened (0 to 1) when
 * the button starts to show and when it is whole.
 */
function SwipeAction({
  className,
  icon,
  label,
  onPress,
  opened,
  shownBy,
  shownFrom,
  tint,
}: {
  className: string;
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  opened: SharedValue<number>;
  shownBy: number;
  shownFrom: number;
  tint: string;
}) {
  const style = useAnimatedStyle(() =>
    actionEntry(
      interpolate(
        opened.get(),
        [shownFrom, shownBy],
        [0, 1],
        Extrapolation.CLAMP
      ),
      1
    )
  );
  return (
    <Pressable
      accessibilityElementsHidden
      accessible={false}
      className="justify-center active:opacity-70"
      onPress={onPress}
      style={{ width: SWIPE_ACTION_WIDTH }}
    >
      <Animated.View className="items-center gap-0.5" style={style}>
        <View
          className={cn(
            "size-9 items-center justify-center rounded-full",
            className
          )}
        >
          <Icon as={icon} className={tint} size={18} />
        </View>
        <ActionLabel>{label}</ActionLabel>
      </Animated.View>
    </Pressable>
  );
}

/**
 * What a full swipe uncovers, as wide as the row: a circle that stretches
 * after the row, and whose icon jumps to its far end once letting go would
 * do the action. There is nothing to tap. `side` is the side it is
 * uncovered on; `moved` is how far the row has gone, in points; `opened` is
 * that as a share of the row.
 */
export function FullSwipe({
  className = "bg-foreground",
  icon,
  label,
  moved,
  opened,
  side,
  tint = "text-background",
}: SwipeProgress & {
  className?: string;
  icon: LucideIcon;
  label: string;
  side: "left" | "right";
  tint?: string;
}) {
  // 1 where the row moves to the right and uncovers the left side.
  const away = side === "left" ? 1 : -1;
  const stretch = useDerivedValue(() =>
    Math.max(away * moved.get() - SWIPE_ACTION_WIDTH, 0)
  );
  const entry = useAnimatedStyle(() =>
    actionEntry(
      interpolate(
        away * moved.get(),
        [SWIPE_ACTION_WIDTH * 0.2, SWIPE_ACTION_WIDTH],
        [0, 1],
        Extrapolation.CLAMP
      ),
      away === 1 ? -1 : 1
    )
  );
  const pill = useAnimatedStyle(() => ({
    width: SWIPE_CIRCLE + stretch.get(),
  }));
  const iconPlace = useAnimatedStyle(() => {
    // In the middle of the pill, then at its far end.
    const along = interpolate(
      opened.get(),
      [FULL_SWIPE, FULL_SWIPE + 0.05],
      [0.5, 1],
      Extrapolation.CLAMP
    );
    return { transform: [{ translateX: away * stretch.get() * along }] };
  });
  const labelPlace = useAnimatedStyle(() => ({
    opacity: interpolate(
      opened.get(),
      [FULL_SWIPE - 0.06, FULL_SWIPE],
      [1, 0],
      Extrapolation.CLAMP
    ),
    transform: [{ translateX: (away * stretch.get()) / 2 }],
  }));
  useAnimatedReaction(
    () => opened.get() >= FULL_SWIPE,
    (isArmed, wasArmed) => {
      if (isArmed && wasArmed === false) {
        scheduleOnRN(impactHaptic, "Medium");
      }
    }
  );
  return (
    <View
      accessibilityElementsHidden
      className={cn(
        "w-full justify-center",
        side === "left" ? "items-start" : "items-end"
      )}
    >
      <Animated.View
        className="items-center gap-0.5"
        style={[{ width: SWIPE_ACTION_WIDTH }, entry]}
      >
        <Animated.View
          className={cn(
            "h-9 rounded-full",
            side === "left" ? "self-start" : "self-end",
            className
          )}
          style={[
            side === "left"
              ? { marginLeft: (SWIPE_ACTION_WIDTH - SWIPE_CIRCLE) / 2 }
              : { marginRight: (SWIPE_ACTION_WIDTH - SWIPE_CIRCLE) / 2 },
            pill,
          ]}
        >
          <Animated.View
            className={cn(
              "size-9 items-center justify-center",
              side === "right" && "self-end"
            )}
            style={iconPlace}
          >
            <Icon as={icon} className={tint} size={18} />
          </Animated.View>
        </Animated.View>
        <Animated.View style={labelPlace}>
          <ActionLabel>{label}</ActionLabel>
        </Animated.View>
      </Animated.View>
    </View>
  );
}
