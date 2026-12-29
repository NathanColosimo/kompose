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
import { useShortcuts } from "@/components/workspace/shortcuts";
import { useInspectorOver } from "@/components/workspace/workspace";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import { EASE_OUT } from "@/lib/easing";
import { endPagePress } from "@/lib/page-prefetch";
import { cn } from "@/lib/utils";

const MARGIN = 8;
/** A drag down this far, or a flick this fast (pt/s), closes the composer. */
const CLOSE_DRAG_PT = 40;
const CLOSE_FLICK = 500;
const OFF_SCREEN = 2000;
/** How far into its open the card is fully drawn (`riding`'s opacity). */
const DRAWN_AT = 0.25;
/** The spring iOS moves its keyboard with. */
const KEYBOARD_SPRING = { damping: 500, mass: 3, stiffness: 1000 };
/** No keyboard this long after focus means a hardware keyboard. */
const NO_KEYBOARD_MS = 300;

const TITLE_FONT = "font-sans-medium text-[17px] leading-[1.42]";

/** Shared by every composer. 0 until the first keyboard of a launch. */
let lastKeyboardHeight = 0;

// A pushed page has slid in by about 550 ms after ⤢. A hand-off still
// waiting at this finishes without `pageSlid`.
const HAND_OFF_MS = 1000;

/** Hides the card of a composer whose page is sliding in over it. */
let handedOff: (() => void) | null = null;

/** The root stack's `transitionEnd`: a page has slid in or out. */
export function pageSlid() {
  handedOff?.();
}

export function useComposer(onClosed?: () => void) {
  const field = React.useRef<TextInputInstance>(null);
  // Callbacks keep the opening they rendered for. Closing invalidates them
  // before the next render, even if the same slot immediately opens again.
  const [opening, setOpening] = React.useState<object | null>(null);
  const active = React.useRef<typeof opening>(null);
  const [isHandedOff, setIsHandedOff] = React.useState(false);
  const finishHandOff = React.useRef<(() => void) | null>(null);

  // 1 while the composer is open, and on its way there and back.
  const shown = useSharedValue(0);
  // How far a drag has pulled the card down.
  const drag = useSharedValue(0);
  // How far up the card sits: where the last keyboard stopped.
  const lift = useSharedValue(0);
  // The first open of a launch has no height to go ahead to: the card rides
  // the keyboard up, its height read on the UI thread each frame.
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

  // Set by `open` until its field is focused, once the card is drawn whole:
  // setting a keyboard up holds the main thread, and an undrawn card with it.
  const isFocusDue = useSharedValue(false);
  const focusField = () => {
    if (active.current) {
      field.current?.focus();
    }
  };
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
    const hides = Keyboard.addListener("keyboardWillHide", () => {
      // Handed off, the card holds still as the page slides over it.
      if (!finishHandOff.current) {
        lift.set(withSpring(0, KEYBOARD_SPRING));
      }
    });
    return () => {
      shows.remove();
      hides.remove();
    };
  }, [lift]);

  /** Finish any outstanding handoff before the caller restores the next draft. */
  function open() {
    const finish = finishHandOff.current;
    finish?.();
    const next = {};
    active.current = next;
    setIsHandedOff(false);
    drag.set(0);
    lift.set(lastKeyboardHeight);
    // Pressed again while open, + gets no focus to end the ride.
    rides.set(lastKeyboardHeight === 0 && !field.current?.isFocused());
    shown.set(withTiming(1, { duration: 200, easing: EASE_OUT }));
    isFocusDue.set(true);
    setOpening(next);
    return Boolean(finish);
  }

  function whileOpen<Args extends unknown[]>(action: (...args: Args) => void) {
    return (...args: Args) => {
      if (opening && opening === active.current) {
        action(...args);
      }
    };
  }

  function focused() {
    const owner = active.current;
    // iOS gives the keyboard back to a field that had it when its column was
    // hidden. Kept while closed, the next open got no focus and stayed hidden.
    if (!owner) {
      field.current?.blur();
      return;
    }
    setTimeout(() => {
      if (owner === active.current && keyboard.height.get() === 0) {
        rides.set(false);
      }
    }, NO_KEYBOARD_MS);
  }

  // A shortcut can beat focus, in which case blur produces no event.
  const close = whileOpen(() => {
    active.current = null;
    isFocusDue.set(false);
    rides.set(false);
    // Handed off, the card stays while the page slides over it.
    if (!finishHandOff.current) {
      shown.set(withTiming(0, { duration: 150, easing: EASE_OUT }));
    }
    setOpening(null);
    onClosed?.();
    field.current?.blur();
  });

  // Closed, so the field blurs, before the slide: a field still focused as
  // the slide began got the keyboard back when the page went back.
  // `then` runs once the page has slid in (`pageSlid`). React hides the card:
  // shared values don't reach a screen while another is pushed over it.
  function handOff(then: () => void) {
    const slid = () => {
      if (finishHandOff.current !== slid) {
        return;
      }
      if (handedOff === slid) {
        handedOff = null;
      }
      clearTimeout(timer);
      finishHandOff.current = null;
      shown.set(0);
      setIsHandedOff(true);
      then();
    };
    const timer = setTimeout(slid, HAND_OFF_MS);
    handedOff = slid;
    finishHandOff.current = slid;
    close();
  }

  return {
    close,
    drag,
    field,
    focused,
    handOff,
    isHandedOff,
    isOpen: opening !== null,
    keyboard,
    lift,
    open,
    rides,
    shown,
    whileOpen,
  };
}

export type ComposerState = ReturnType<typeof useComposer>;

export function Composer({
  addLabel,
  canAdd,
  children,
  composer,
  fieldLabel,
  onAdd: add,
  onChangeText,
  onExpand,
  onExpandPressIn,
  placeholder,
  value,
}: {
  addLabel: string;
  canAdd: boolean;
  children?: React.ReactNode;
  composer: ComposerState;
  fieldLabel: string;
  onAdd: () => void;
  onChangeText: (text: string) => void;
  onExpand: () => void;
  onExpandPressIn: () => void;
  placeholder: string;
  value: string;
}) {
  const insets = useSafeAreaInsets();
  const inspectorOver = useInspectorOver();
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
  const onAdd = composer.whileOpen(add);
  // As the web's new-task and new-event forms: Esc closes as a tap outside
  // does, ⌘↩ adds. A card, so its field doesn't hold Esc back.
  useShortcuts(
    isOpen ? { close, ...(canAdd ? { save: onAdd } : {}) } : {},
    isOpen
  );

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
    // keyboard to a field inside a view that takes no touches.
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View
        accessibilityElementsHidden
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
          style={[{ left: MARGIN, right: inspectorOver + MARGIN }, riding]}
        >
          <View
            accessibilityElementsHidden={!isOpen}
            accessibilityViewIsModal={isOpen}
            className={cn(
              "border-border bg-card rounded-3xl px-2 py-2 shadow-lg shadow-black/20",
              isHandedOff && "opacity-0"
            )}
            style={{ borderWidth: StyleSheet.hairlineWidth }}
          >
            <View className="flex-row items-end gap-1">
              {/* The field is as tall as this hidden copy of its text, which stops at
                  three lines; the field scrolls past that. */}
              <View className="flex-1 py-1.5 pl-2">
                <Text
                  accessibilityElementsHidden
                  className={cn(TITLE_FONT, "opacity-0")}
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
                  onBlur={close}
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
                onPress={composer.whileOpen(onExpand)}
                onPressIn={composer.whileOpen(onExpandPressIn)}
                onPressOut={endPagePress}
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

export function ComposerChips({ children }: { children: React.ReactNode }) {
  return (
    <View className="w-full flex-row flex-wrap gap-2 pb-1">{children}</View>
  );
}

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

export const COMPOSER_CHIP = cn(
  "min-h-8 shrink flex-row items-center gap-1.5 rounded-full py-1 pr-2 pl-2.5",
  VALUE_FILL
);

export function ComposerChipIcon({ as }: { as: LucideIcon }) {
  return <Icon as={as} className="text-muted-foreground" size={13} />;
}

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
