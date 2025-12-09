import type { LucideIcon } from "lucide-react-native";
import { Maximize2, X } from "lucide-react-native";
import React from "react";
import type { TextInputInstance } from "react-native";
import { Keyboard, Pressable, StyleSheet, TextInput, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  KeyboardState,
  useAnimatedKeyboard,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { VALUE_FILL } from "@/components/form/form";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_OUT } from "@/lib/easing";
import { cn } from "@/lib/utils";

/**
 * A card on top of the keyboard where a new task is typed, with Add and
 * an expand button to the full page. The task composer is built from it.
 * See documents/mobile-task-editor.md, "The composer".
 */

/** The room between the card and the keyboard, and the screen's sides. */
const MARGIN = 8;
/** A drag down this far, or a flick this fast (pt/s), closes the composer. */
const CLOSE_DRAG_PT = 40;
const CLOSE_FLICK = 500;
/** Where the card is while the composer is closed: below the screen. */
const OFF_SCREEN = 2000;
/** How far into its open the card is fully drawn (`riding`'s opacity). */
const DRAWN_AT = 0.25;
/** The spring iOS moves its keyboard with. */
const KEYBOARD_SPRING = { damping: 500, mass: 3, stiffness: 1000 };
/**
 * A first open whose keyboard hasn't started this long after its field was
 * focused has none to ride (a hardware keyboard), and shows on the tab bar.
 */
const NO_KEYBOARD_MS = 300;

const TITLE_FONT = "font-sans-medium text-[17px] leading-[1.42]";

/**
 * How high the last keyboard stopped. None before the first keyboard of a
 * launch: that open rides the keyboard up instead (`rides`).
 */
let lastKeyboardHeight = 0;

/**
 * A page pushed with a composer's draft has slid in well within this long
 * after ⤢ (its slide starts about 100 ms after the lift, 200 on the first
 * of a launch, and takes about 350). A hand-off still waiting then
 * finishes without it.
 */
const HAND_OFF_MS = 1000;

/** Hides the card of a composer whose page is sliding in over it. */
let handedOff: (() => void) | null = null;

/** The root stack's `transitionEnd`: a page has slid in or out. */
export function pageSlid() {
  handedOff?.();
}

/**
 * A composer's state, for its parent to open it and to know whether it is
 * open (the model loads with the first open, say).
 */
export function useComposer() {
  const field = React.useRef<TextInputInstance>(null);
  const [isOpen, setIsOpen] = React.useState(false);
  // The full page has the draft, and the card is gone until the next open.
  const [isHandedOff, setIsHandedOff] = React.useState(false);
  // From ⤢ until the page has slid over the card (`handOff`).
  const isHandingOff = React.useRef(false);

  // 1 while the composer is open, and on its way there and back. A shared
  // value, so the card shows in the frame after the touch whatever React
  // is doing.
  const shown = useSharedValue(0);
  // How far a drag has pulled the card down.
  const drag = useSharedValue(0);
  // How far up the card sits: where the keyboard will stop. The card goes
  // there ahead of the keyboard instead of riding it up, because nothing in
  // the app moves while iOS sets a keyboard up: a card that followed the
  // keyboard (`useAnimatedKeyboard`, or a spring from the keyboard's
  // events) sat under it for the first frames of every open. Down, it does
  // follow. The height is the last keyboard's.
  const lift = useSharedValue(0);
  // The first open of a launch, until its keyboard is up: there is no
  // height to go ahead to, and iOS holds the app while it sets its first
  // keyboard up. The card is hidden until the keyboard starts, then sits on
  // it all the way up, one move from the bottom of the screen. Shown on
  // the tab bar meanwhile, it stood there for that hold and then rose: two
  // moves. The screen dims in the frame after the touch either way.
  // `keyboard` is read on the UI thread each frame: the keyboard's events
  // reach JS late in a launch, while the model loads, and a card moved from
  // them showed only as the keyboard stopped.
  const rides = useSharedValue(false);
  const keyboard = useAnimatedKeyboard();
  useAnimatedReaction(
    () => rides.get() && keyboard.state.get() === KeyboardState.OPEN,
    (isUp) => {
      if (isUp) {
        lift.set(keyboard.height.get());
        rides.set(false);
      }
    }
  );

  // Set by `open` until its field is focused, which waits for the card to be
  // drawn whole: setting a keyboard up holds the main thread, the first
  // keyboard of a launch for 150 to 650 ms, and a field focused two frames
  // after the touch sometimes held a card that had not been drawn yet.
  const isFocusDue = useSharedValue(false);
  const focusField = () => field.current?.focus();
  useAnimatedReaction(
    () => isFocusDue.get() && shown.get() >= DRAWN_AT,
    (isDrawn) => {
      if (isDrawn) {
        isFocusDue.set(false);
        // A frame on, when the frame with the card has gone to the screen.
        requestAnimationFrame(() => scheduleOnRN(focusField));
      }
    }
  );

  React.useEffect(() => {
    const shows = Keyboard.addListener("keyboardWillShow", (event) => {
      lastKeyboardHeight = event.endCoordinates.height;
      // On the tab bar, the card rides the keyboard up; ahead of it, the
      // keyboard's height corrects the last one's.
      lift.set(
        lift.get() === 0
          ? withSpring(lastKeyboardHeight, KEYBOARD_SPRING)
          : withTiming(lastKeyboardHeight, { duration: 200, easing: EASE_OUT })
      );
    });
    const hides = Keyboard.addListener("keyboardWillHide", () =>
      lift.set(withSpring(0, KEYBOARD_SPRING))
    );
    return () => {
      shows.remove();
      hides.remove();
    };
  }, [lift]);

  /** Shows the card and gives its field the keyboard. */
  function open() {
    setIsHandedOff(false);
    drag.set(0);
    lift.set(lastKeyboardHeight);
    rides.set(lastKeyboardHeight === 0);
    shown.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
    isFocusDue.set(true);
    setIsOpen(true);
  }

  // The composer is open for as long as its field has the keyboard, so
  // every way of putting the keyboard away closes it.
  function close() {
    field.current?.blur();
  }
  /** The field has the keyboard, or has none to show (`rides`). */
  function focused() {
    setTimeout(() => {
      if (keyboard.height.get() === 0) {
        rides.set(false);
      }
    }, NO_KEYBOARD_MS);
  }
  function closed() {
    isFocusDue.set(false);
    rides.set(false);
    // Handed off, the card stays while the page slides over it.
    if (!isHandingOff.current) {
      shown.set(withTiming(0, { duration: 150, easing: EASE_OUT }));
    }
    setIsOpen(false);
  }

  /**
   * Closes the composer for a page pushed with its draft. The keyboard
   * goes down with the push: a page that took it from the field got it
   * only after the slide, iOS having carried the field's out with the
   * screen under the page, and a field still focused as the slide began
   * got the keyboard back when the page went back. The card stays while
   * the page slides over it, riding the keyboard down, and once the page
   * is in (`pageSlid`) the card is hidden
   * and `then` empties the field. Hidden with the push, the card was gone
   * for a frame before the page came, the keyboard falling over the bare
   * list. It is hidden by React, since the shared values don't reach a
   * screen while another is pushed over it, and the card stayed up, empty,
   * when the page went back.
   */
  function handOff(then: () => void) {
    isHandingOff.current = true;
    close();
    const slid = () => {
      handedOff = null;
      clearTimeout(timer);
      isHandingOff.current = false;
      shown.set(0);
      setIsHandedOff(true);
      then();
    };
    const timer = setTimeout(slid, HAND_OFF_MS);
    handedOff = slid;
  }

  return {
    close,
    closed,
    drag,
    field,
    focused,
    handOff,
    isHandedOff,
    isOpen,
    keyboard,
    lift,
    open,
    rides,
    shown,
  };
}

export type ComposerState = ReturnType<typeof useComposer>;

/**
 * The composer's card on top of the keyboard, over a light dimming of the
 * screen: the field, the expand button and Add, then `children` under them
 * (what was read, the chips). A tap on the screen behind, a swipe down on
 * the card or putting the keyboard away closes it.
 */
export function Composer({
  addLabel,
  canAdd,
  children,
  composer,
  fieldLabel,
  onAdd,
  onChangeText,
  onClosed,
  onExpand,
  placeholder,
  value,
}: {
  /** Add's name for VoiceOver: "Add task". */
  addLabel: string;
  canAdd: boolean;
  children?: React.ReactNode;
  composer: ComposerState;
  /** The field's name for VoiceOver: "New task". */
  fieldLabel: string;
  /** Add, and Return in the field. */
  onAdd: () => void;
  onChangeText: (text: string) => void;
  onClosed?: () => void;
  onExpand: () => void;
  placeholder: string;
  value: string;
}) {
  const insets = useSafeAreaInsets();
  const { isDarkColorScheme } = useColorScheme();
  const textColor = useColor("text");
  const placeholderColor = useColor("textMuted");
  const {
    close,
    drag,
    field,
    isHandedOff,
    isOpen,
    keyboard,
    lift,
    rides,
    shown,
  } = composer;

  // Each tab's safe area ends at the top of the tab bar, so until the
  // keyboard is higher than the bar the card rests on the bar.
  const rest = insets.bottom;
  const riding = useAnimatedStyle(() => {
    const isRiding = rides.get();
    const height = isRiding ? keyboard.height.get() : lift.get();
    return {
      // Solid from the first frame, and faded only at the end of closing: a
      // fade in would stop half way while the keyboard is set up.
      opacity:
        isRiding && height === 0 ? 0 : Math.min(1, shown.get() / DRAWN_AT),
      transform: [
        {
          translateY:
            shown.get() === 0
              ? OFF_SCREEN
              : drag.get() -
                (isRiding ? height : Math.max(height, rest)) -
                MARGIN,
        },
      ],
    };
  });
  const dimming = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    onDeactivate: (event) => {
      "worklet";
      if (event.translationY > CLOSE_DRAG_PT || event.velocityY > CLOSE_FLICK) {
        scheduleOnRN(close);
      } else {
        drag.set(
          withSpring(0, {
            dampingRatio: 0.8,
            duration: 400,
            velocity: event.velocityY,
          })
        );
      }
    },
    onUpdate: (event) => {
      "worklet";
      // Up, it gives less and less.
      drag.set(
        event.translationY > 0
          ? event.translationY
          : -Math.sqrt(-event.translationY)
      );
    },
  });

  return (
    // Never `pointerEvents="none"`, here or on the card: iOS won't give the
    // keyboard to a field inside a view that takes no touches. Closed, the
    // card is off the screen instead.
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents={isOpen ? "auto" : "none"}
        style={[
          StyleSheet.absoluteFill,
          {
            // The header above is the system's and stays as it is, so the
            // dimming starts from nothing under it.
            backgroundImage: `linear-gradient(to bottom, transparent, ${isDarkColorScheme ? "rgba(0,0,0,0.5)" : "rgba(0,0,0,0.2)"} 30%)`,
          },
          dimming,
        ]}
      >
        <Pressable onPress={close} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View
          className="absolute bottom-0"
          style={[{ left: MARGIN, right: MARGIN }, riding]}
        >
          <View
            accessibilityElementsHidden={!isOpen}
            accessibilityViewIsModal={isOpen}
            className={cn(
              "border-border bg-card rounded-3xl px-2 py-2 shadow-lg shadow-black/20",
              isHandedOff && "opacity-0"
            )}
            importantForAccessibility={isOpen ? "auto" : "no-hide-descendants"}
            onAccessibilityEscape={close}
            style={{ borderWidth: StyleSheet.hairlineWidth }}
          >
            <View className="flex-row items-end gap-1">
              {/* The field is as tall as this hidden copy of its text, which
                stops at three lines; the field scrolls past that. Both set
                their lines the same height, so a scrolled field shows
                whole lines. */}
              <View className="flex-1 py-1.5 pl-2">
                <Text
                  accessibilityElementsHidden
                  className={cn(TITLE_FONT, "opacity-0")}
                  importantForAccessibility="no"
                  numberOfLines={3}
                >
                  {`${value}​`}
                </Text>
                <TextInput
                  accessibilityLabel={fieldLabel}
                  className={cn(
                    // iOS sets the letters low in a taller line, so the last
                    // line's tails need room under it.
                    "absolute inset-0 mt-1.5 mb-[3px] ml-2 p-0 pb-[3px]",
                    TITLE_FONT,
                    !value && "font-sans"
                  )}
                  multiline
                  onBlur={() => {
                    composer.closed();
                    onClosed?.();
                  }}
                  onChangeText={onChangeText}
                  onFocus={composer.focused}
                  onSubmitEditing={onAdd}
                  placeholder={placeholder}
                  placeholderTextColor={placeholderColor}
                  ref={field}
                  selectionColor={textColor}
                  style={{ color: textColor }}
                  submitBehavior="submit"
                  value={value}
                />
              </View>
              <Pressable
                accessibilityLabel="More details"
                accessibilityRole="button"
                className="size-9 items-center justify-center rounded-full active:opacity-60"
                hitSlop={4}
                onPress={onExpand}
              >
                <Icon
                  as={Maximize2}
                  className="text-muted-foreground"
                  size={17}
                />
              </Pressable>
              <Pressable
                accessibilityLabel={addLabel}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canAdd }}
                className={cn(
                  "bg-foreground min-h-9 justify-center rounded-full px-4 active:opacity-60",
                  !canAdd && "opacity-30"
                )}
                disabled={!canAdd}
                hitSlop={4}
                onPress={onAdd}
              >
                <Text className="font-sans-medium text-background text-[15px]">
                  Add
                </Text>
              </Pressable>
            </View>
            <View className="px-2">{children}</View>
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

/** The chips under the field, which wrap onto more lines. */
export function ComposerChips({ children }: { children: React.ReactNode }) {
  return (
    <View className="w-full flex-row flex-wrap gap-2 pb-1">{children}</View>
  );
}

/** A chip's face: what it is, and a mark for what a tap does. */
export function ComposerChipFace({
  label,
  leading,
  trailing,
}: {
  label: string;
  leading?: React.ReactNode;
  trailing?: LucideIcon;
}) {
  return (
    <>
      {leading}
      <Text className="shrink text-[14px]" numberOfLines={1}>
        {label}
      </Text>
      {trailing ? (
        <Icon as={trailing} className="text-muted-foreground" size={12} />
      ) : null}
    </>
  );
}

/** The pill every chip is, for one inside a menu. */
export const COMPOSER_CHIP = cn(
  "min-h-8 shrink flex-row items-center gap-1.5 rounded-full py-1 pr-2 pl-2.5",
  VALUE_FILL
);

/** A chip's icon, before its label. */
export function ComposerChipIcon({ as }: { as: LucideIcon }) {
  return <Icon as={as} className="text-muted-foreground" size={13} />;
}

/**
 * One thing the new task will have. With `onRemove`, a tap takes
 * it off and leaves its words in the title; without, it only shows.
 */
export function ComposerChip({
  label,
  leading,
  onRemove,
  spoken,
}: {
  label: string;
  leading?: React.ReactNode;
  onRemove?: () => void;
  /** For VoiceOver, when `label` would be read wrongly ("30m" as metres). */
  spoken?: string;
}) {
  if (!onRemove) {
    return (
      <View
        accessibilityLabel={spoken ?? label}
        accessible
        className={COMPOSER_CHIP}
      >
        <ComposerChipFace label={label} leading={leading} />
      </View>
    );
  }
  return (
    <Pressable
      accessibilityHint="Removes it and keeps its words in the title"
      accessibilityLabel={spoken ?? label}
      accessibilityRole="button"
      className={cn(COMPOSER_CHIP, "active:opacity-60")}
      hitSlop={6}
      onPress={onRemove}
    >
      <ComposerChipFace label={label} leading={leading} trailing={X} />
    </Pressable>
  );
}
