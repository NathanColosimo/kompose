import { DateTimePicker } from "@expo/ui/community/datetime-picker";
import { MenuView } from "@expo/ui/community/menu";
import { Picker } from "@expo/ui/community/picker";
import { DatePicker, Host } from "@expo/ui/swift-ui";
import { datePickerStyle } from "@expo/ui/swift-ui/modifiers";
import { useIsFocused, useNavigation, useRoute, useRouter } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router/native-stack";
import type { ParamListBase } from "expo-router/react-navigation";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import ChevronsUpDown from "lucide-react-native/icons/chevrons-up-down";
import Minus from "lucide-react-native/icons/minus";
import Plus from "lucide-react-native/icons/plus";
import React from "react";
import type {
  HostInstance,
  LayoutChangeEvent,
  PressableProps,
  TextInputInstance,
  TextInputProps,
} from "react-native";
import {
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  useAnimatedRef,
  useScrollOffset,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Temporal } from "temporal-polyfill";
import { askDiscard } from "@/components/form/leave-guard";
import type { RowScroll } from "@/components/reorder/use-row-drag";
import { Icon } from "@/components/ui/icon";
import { ScrolledBar, useTitleRoom } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";
import { useKeyboardHeight } from "@/components/ui/undo-notice";
import { useShortcuts } from "@/components/workspace/shortcuts";
import { useColor } from "@/hooks/use-color";
import { BAR_ICONS } from "@/lib/bar-icons";
import { useColorScheme } from "@/lib/color-scheme-context";
import { InspectorFirstPageContext } from "@/lib/layout";
import { useBarOverlap } from "@/lib/stack-options";
import { dateToPlainTime, plainTimeToDate } from "@/lib/time-format";
import { cn } from "@/lib/utils";

/** How often a person has opened or closed part of a form. */
let openings = 0;

/**
 * Call before a state change that opens or closes part of a form. Nothing
 * fades: a closing picker stayed in sight under the rows sliding over it.
 */
export function animateFormLayout() {
  openings += 1;
  LayoutAnimation.configureNext({
    duration: 200,
    update: { type: "easeOut" },
  });
}

export function useFormPicker<Picker extends string>() {
  const [openPicker, setOpenPicker] = React.useState<Picker | null>(null);

  function togglePicker(picker: Picker) {
    Keyboard.dismiss();
    animateFormLayout();
    setOpenPicker((current) => (current === picker ? null : picker));
  }

  function closePicker() {
    animateFormLayout();
    setOpenPicker(null);
  }

  return { closePicker, openPicker, togglePicker };
}

const RevealContext = React.createContext<
  (row: HostInstance, hasOpened: boolean) => void
>(() => undefined);

const ScrollContext = React.createContext<RowScroll | null>(null);

export function useFormScroll(): RowScroll {
  const scroll = React.useContext(ScrollContext);
  if (!scroll) {
    throw new Error("useFormScroll must be used inside FormScroll");
  }
  return scroll;
}

const BUILD_GAP_MS = 120;

/** Null outside a form. */
const BuildQueueContext = React.createContext<
  ((build: () => void) => () => void) | null
>(null);

interface BuildQueue {
  /** The page has arrived. */
  isAtRest: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  waiting: (() => void)[];
}

function buildNext(queue: BuildQueue) {
  queue.timer = undefined;
  const build = queue.waiting.shift();
  if (build) {
    build();
    queue.timer = setTimeout(buildNext, BUILD_GAP_MS, queue);
  }
}

/**
 * Builds a form's closed pickers one at a time, once its page has arrived:
 * iOS takes 45 to 65 ms to build a wheel.
 */
function useBuildQueue() {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const queueRef = React.useRef<BuildQueue>({
    isAtRest: false,
    timer: undefined,
    waiting: [],
  });

  React.useEffect(() => {
    const queue = queueRef.current;
    // Once: the event comes again when a swipe back is let go of.
    const unsubscribe = navigation.addListener("transitionEnd", () => {
      unsubscribe();
      queue.isAtRest = true;
      buildNext(queue);
    });
    return () => {
      unsubscribe();
      clearTimeout(queue.timer);
    };
  }, [navigation]);

  return React.useCallback((build: () => void) => {
    const queue = queueRef.current;
    queue.waiting.push(build);
    if (queue.isAtRest && queue.timer === undefined) {
      queue.timer = setTimeout(buildNext, BUILD_GAP_MS, queue);
    }
    return () => {
      queue.waiting = queue.waiting.filter((each) => each !== build);
    };
  }, []);
}

/** `heading` draws the page's heading and puts `onTitleLayout` on its title. */
export function FormScroll({
  children,
  heading,
  rightButtons,
  title,
}: {
  children: React.ReactNode;
  heading: (
    onTitleLayout: (event: LayoutChangeEvent) => void
  ) => React.ReactNode;
  rightButtons: number;
  title: string;
}) {
  const queueBuild = useBuildQueue();
  const headerHeight = useHeaderHeight();
  const barOverlap = useBarOverlap();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const rowScroll = React.useMemo(
    () => ({
      bars: { bottom: insets.bottom, top: barOverlap },
      offset,
      ref: scroll,
    }),
    [barOverlap, insets.bottom, offset, scroll]
  );
  const [openedAt] = React.useState({ x: 0, y: -headerHeight });
  // The bar's height changes as a page opens and as an iPad turns. A page at
  // its top stays there, and one scrolled down keeps its place.
  React.useLayoutEffect(() => {
    const view = scroll.current;
    if (view && view.scrollTop <= 0) {
      view.scrollTo({ animated: false, y: -headerHeight });
    }
  }, [headerHeight, scroll]);
  const titleRoom = useTitleRoom();
  const keyboardHeight = useKeyboardHeight();
  const openingsBefore = React.useRef(openings);
  const reveal = React.useCallback(
    (row: HostInstance, hasOpened: boolean) => {
      const view = scroll.current;
      // A weekly event's page opens with its weekdays. Nobody opened those.
      if (!view || (hasOpened && openings === openingsBefore.current)) {
        return;
      }
      const frame = view.getBoundingClientRect();
      const rect = row.getBoundingClientRect();
      const bottom = Keyboard.metrics()?.screenY ?? frame.bottom;
      // A row taller than the screen shows from its top, under the bar.
      const by = Math.min(
        rect.top - frame.top - barOverlap,
        Math.max(rect.bottom + 16 - Math.min(frame.bottom, bottom), 0)
      );
      // As a field loses focus, React Native scrolls to it, however far away.
      // Scrolling from here, even by 0, ends that.
      if (by > 0 || hasOpened) {
        view.scrollTo({ animated: true, y: view.scrollTop + by });
      }
    },
    [barOverlap, scroll]
  );
  return (
    <>
      <Animated.ScrollView
        automaticallyAdjustKeyboardInsets
        // iOS adds its own to ours, and on the first page after a launch they
        // put the scroll bar in the middle of the page.
        automaticallyAdjustsScrollIndicatorInsets={false}
        contentContainerClassName="gap-5 px-4 pt-1"
        // Leave room to scroll the title away in the content. Changing
        // contentInset as a checklist grows overwrites iOS's keyboard inset.
        contentContainerStyle={{
          minHeight:
            height - headerHeight - insets.bottom + titleRoom.titleBottom,
          paddingBottom: Math.max(16 - insets.bottom, 0),
        }}
        // Not iOS's own insets ("automatic"): as the keyboard comes and goes,
        // React Native keeps the page within these, and doesn't count iOS's.
        contentInset={{ bottom: insets.bottom, top: headerHeight }}
        contentInsetAdjustmentBehavior="never"
        contentOffset={openedAt}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        ref={scroll}
        scrollIndicatorInsets={{ bottom: insets.bottom, top: headerHeight }}
        // Android insets nothing. Made shorter, the page scrolls to the field.
        style={
          Platform.OS === "android"
            ? { marginBottom: keyboardHeight }
            : undefined
        }
      >
        <BuildQueueContext value={queueBuild}>
          <RevealContext value={reveal}>
            <ScrollContext value={rowScroll}>
              {heading(titleRoom.onTitleLayout)}
              {children}
            </ScrollContext>
          </RevealContext>
        </BuildQueueContext>
      </Animated.ScrollView>
      <ScrolledBar
        rightButtons={rightButtons}
        scrollRef={scroll}
        title={title}
        titleBottom={titleRoom.titleBottom}
      />
    </>
  );
}

const CARD = "bg-card border-border overflow-hidden rounded-[20px] border";

export function FormSection({
  children,
  footer,
  footerIsError = false,
  title,
}: {
  children: React.ReactNode;
  footer?: string;
  /** The footer says why the section's values can't be saved. */
  footerIsError?: boolean;
  title?: string;
}) {
  return (
    <View className="gap-2">
      {title ? (
        <Text
          accessibilityRole="header"
          className="font-sans-medium text-muted-foreground px-4 text-[13px]"
        >
          {title}
        </Text>
      ) : null}
      <View className={CARD} style={{ borderCurve: "continuous" }}>
        {/* Every item draws a hairline above itself; the first one's is
            pulled out of the card and clipped. */}
        <View style={{ marginTop: -StyleSheet.hairlineWidth }}>{children}</View>
      </View>
      {footer ? (
        <Text
          className={cn(
            "px-4 text-[13px] leading-snug",
            footerIsError ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

export function FormItem({
  children,
  className,
  revealWhenFocused,
}: {
  children: React.ReactNode;
  className?: string;
  revealWhenFocused?: boolean;
}) {
  const reveal = React.useContext(RevealContext);
  function onLayout({ currentTarget }: LayoutChangeEvent) {
    const field = TextInput.State.currentlyFocusedInput();
    if (
      field &&
      typeof currentTarget !== "number" &&
      currentTarget.contains(field)
    ) {
      reveal(currentTarget, false);
    }
  }
  return (
    <View onLayout={revealWhenFocused ? onLayout : undefined}>
      <View
        className="bg-border ml-4"
        style={{ height: StyleSheet.hairlineWidth }}
      />
      <View className={className}>{children}</View>
    </View>
  );
}

/** Any larger, and an iPhone's line has no room for a title's longer words. */
export const MAX_TITLE_TEXT_SCALE = 2;
/** For text in a fixed room: the composer over a keyboard, a weekday's circle. */
export const MAX_TIGHT_TEXT_SCALE = 1.6;

/**
 * A hidden copy of the text sets the field's height: sized by its own
 * measure, the iOS text view drops its last line. `className` sets the font
 * and its size, and no line height. The placeholder is in the regular
 * weight, so in a heavier field it doesn't read as text that was typed.
 */
export function FormTextArea({
  className,
  fill = false,
  focusOnOpen = false,
  ...props
}: Omit<
  TextInputProps,
  "autoFocus" | "multiline" | "scrollEnabled" | "value"
> & {
  fill?: boolean;
  /** Not `autoFocus`: iOS then brings the keyboard up before the slide in. */
  focusOnOpen?: boolean;
  value: string;
}) {
  const placeholderColor = useColor("textMuted");
  const textColor = useColor("text");
  const selectionColor = useColor("selection");
  const font = cn(className, !props.value && "font-sans");
  const field = React.useRef<TextInputInstance>(null);
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  React.useEffect(() => {
    if (!focusOnOpen) {
      return;
    }
    // Once: the event comes again when a swipe back is let go of.
    const unsubscribe = navigation.addListener("transitionStart", () => {
      unsubscribe();
      field.current?.focus();
    });
    return unsubscribe;
  }, [focusOnOpen, navigation]);
  return (
    // The spare room overlaps the padding under the field.
    <View className={cn("-mb-2", fill && "grow")}>
      <Text
        accessibilityElementsHidden
        className={cn(font, "pb-2 leading-[1.42] opacity-0")}
        maxFontSizeMultiplier={props.maxFontSizeMultiplier}
      >
        {/* The zero-width space gives an empty last line its height. */}
        {`${props.value || props.placeholder || ""}\u200B`}
      </Text>
      <TextInput
        // Android's field has room of its own, and centres its text.
        className={cn("android:p-0 android:align-top absolute inset-0", font)}
        multiline
        placeholderTextColor={placeholderColor}
        ref={field}
        // A drag that starts on the field scrolls the page. By default the
        // field keeps the touch, and takes the keyboard when the drag ends.
        rejectResponderTermination={false}
        scrollEnabled={false}
        selectionColor={selectionColor}
        style={{ color: textColor }}
        {...props}
      />
    </View>
  );
}

export function FormHeading({
  lines,
  onTitleLayout,
  title,
}: {
  lines: string[];
  onTitleLayout: (event: LayoutChangeEvent) => void;
  title: string;
}) {
  return (
    <View className="gap-1 px-1">
      <Text
        accessibilityRole="header"
        className="font-sans-medium text-[26px]"
        maxFontSizeMultiplier={MAX_TITLE_TEXT_SCALE}
        onLayout={onTitleLayout}
        selectable
      >
        {title}
      </Text>
      {lines.map((line) => (
        <Text className="text-muted-foreground text-[17px]" key={line}>
          {line}
        </Text>
      ))}
    </View>
  );
}

export function FormNotes({
  onChangeText,
  value,
}: {
  onChangeText: (value: string) => void;
  value: string;
}) {
  return (
    <View
      className={cn(CARD, "min-h-[72px] grow px-4 py-3")}
      style={{ borderCurve: "continuous" }}
    >
      <FormTextArea
        accessibilityLabel="Notes"
        className="font-sans text-[16px]"
        fill
        onChangeText={onChangeText}
        placeholder="Notes"
        value={value}
      />
    </View>
  );
}

export function titleExampleHint(example: string | undefined) {
  return example && `A day, time and length can be typed too, as in ${example}`;
}

/**
 * `example` isn't the field's placeholder: at a title's size, an example
 * there read as text that was typed.
 */
export function FormTitleReading({
  children,
  example,
  saved,
  typed,
}: {
  children?: React.ReactNode;
  example?: string;
  saved: string;
  typed: string;
}) {
  const savesAs = saved !== "" && saved !== typed.trim();
  const showsExample = example !== undefined && typed.trim() === "";
  if (!(savesAs || children || showsExample)) {
    return null;
  }
  return (
    <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1 pt-3">
      {showsExample ? (
        // The field's hint says it to VoiceOver.
        <Text
          accessibilityElementsHidden
          className="text-muted-foreground text-[13px]"
          maxFontSizeMultiplier={MAX_TIGHT_TEXT_SCALE}
        >
          {`Try “${example}”`}
        </Text>
      ) : null}
      {savesAs ? (
        <Text
          className="text-muted-foreground text-[13px]"
          maxFontSizeMultiplier={MAX_TIGHT_TEXT_SCALE}
        >
          {`Saves as “${saved}”`}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/**
 * Past iOS's standard text sizes, a row's values go under its label, and a
 * long one takes more lines.
 */
const STACKED_FORM_ROW_FONT_SCALE = 1.4;

/** `children` go under the row, inside it: the place for its `FormDrawer`s. */
export function FormRow({
  children,
  label,
  trailing,
}: {
  children?: React.ReactNode;
  label: string;
  trailing?: React.ReactNode;
}) {
  const reveal = React.useContext(RevealContext);
  const row = React.useRef<HostInstance>(null);
  const openHeight = React.useRef(0);
  const stacked =
    useWindowDimensions().fontScale >= STACKED_FORM_ROW_FONT_SCALE;
  return (
    <FormItem>
      {/* Clipped: a picker is uncovered as its row grows. */}
      <View className="overflow-hidden" ref={row}>
        <View
          className={cn(
            "min-h-[52px] py-2 pr-3 pl-4",
            stacked ? "gap-2" : "flex-row items-center justify-between gap-3"
          )}
        >
          <Text className="shrink-0 text-[17px]">{label}</Text>
          <View
            className={cn(
              "shrink flex-row flex-wrap items-center gap-2",
              !stacked && "justify-end"
            )}
          >
            {trailing}
          </View>
        </View>
        {/* Laid out again when a picker opens or changes height. */}
        <View
          onLayout={(event) => {
            const { height } = event.nativeEvent.layout;
            if (height > 0 && row.current) {
              reveal(row.current, height !== openHeight.current);
            }
            openHeight.current = height;
          }}
        >
          {children}
        </View>
      </View>
    </FormItem>
  );
}

/**
 * A picker's place under its row. Its content is built while it is closed,
 * and kept: built as its row opened, a wheel held its first frames back.
 */
export function FormDrawer({
  children,
  open,
}: {
  children: React.ReactNode;
  open: boolean;
}) {
  const enqueue = React.useContext(BuildQueueContext);
  const [isBuilt, setIsBuilt] = React.useState(open);
  if (open && !isBuilt) {
    setIsBuilt(true);
  }
  React.useEffect(() => {
    if (!isBuilt) {
      return enqueue?.(() => setIsBuilt(true));
    }
  }, [enqueue, isBuilt]);
  return (
    <View
      accessibilityElementsHidden={!open}
      className="overflow-hidden"
      pointerEvents={open ? "auto" : "none"}
      style={open ? undefined : { height: 0 }}
    >
      {/* On Android the clock reads its time only once, as it is built. */}
      {isBuilt && (open || Platform.OS !== "android") ? children : null}
    </View>
  );
}

/**
 * In dark the theme's `secondary` is two points of lightness off the card,
 * so a pill there takes `accent`.
 */
export const VALUE_FILL = "bg-secondary dark:bg-accent";

export function FormChip({
  active = false,
  children,
  disabled,
  muted = false,
  ...pressable
}: {
  active?: boolean;
  children: React.ReactNode;
  disabled?: boolean;
  muted?: boolean;
} & Pick<
  PressableProps,
  "accessibilityLabel" | "onLayout" | "onPress" | "onPressIn" | "onPressOut"
>) {
  return (
    <Pressable
      {...pressable}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      className={cn(
        "min-h-9 flex-row items-center gap-1.5 rounded-full px-3.5 py-1 active:opacity-60",
        active ? "bg-foreground" : VALUE_FILL,
        disabled && "opacity-40"
      )}
      disabled={disabled}
      hitSlop={4}
    >
      {typeof children === "string" ? (
        <Text
          className={cn(
            "text-[15px]",
            active && "text-background",
            muted && !active && "text-muted-foreground"
          )}
        >
          {children}
        </Text>
      ) : (
        children
      )}
    </Pressable>
  );
}

export interface MenuOption<TValue extends string> {
  color?: string;
  label: string;
  value: TValue;
}

export function ChoiceMenu<TValue extends string>({
  children,
  onChange,
  options,
  value,
}: {
  children: React.ReactNode;
  onChange: (value: TValue) => void;
  options: readonly MenuOption<TValue>[];
  value: TValue;
}) {
  return (
    <MenuView
      actions={options.map((option) => ({
        id: option.value,
        image: option.color ? "circle.fill" : undefined,
        imageColor: option.color,
        state: option.value === value ? "on" : "off",
        title: option.label,
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = options.find(
          (option) => option.value === nativeEvent.event
        );
        if (picked) {
          onChange(picked.value);
        }
      }}
    >
      {children}
    </MenuView>
  );
}

export function FormMenu<TValue extends string>({
  accessibilityLabel,
  label,
  onChange,
  options,
  value,
}: {
  accessibilityLabel: string;
  label?: string;
  onChange: (value: TValue) => void;
  options: readonly MenuOption<TValue>[];
  value: TValue;
}) {
  const chosen = options.find((option) => option.value === value);
  const stacked =
    useWindowDimensions().fontScale >= STACKED_FORM_ROW_FONT_SCALE;
  return (
    <ChoiceMenu onChange={onChange} options={options} value={value}>
      <View
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityValue={{ text: label ?? chosen?.label }}
        accessible
        className={cn(
          VALUE_FILL,
          "min-h-9 flex-row items-center gap-1.5 rounded-full py-1 pr-2.5 pl-3.5"
        )}
      >
        {chosen?.color ? (
          <View
            className="size-2.5 rounded-full"
            style={{ backgroundColor: chosen.color }}
          />
        ) : null}
        <Text
          className="shrink text-[15px]"
          numberOfLines={stacked ? undefined : 1}
        >
          {label ?? chosen?.label}
        </Text>
        <Icon as={ChevronsUpDown} className="text-muted-foreground" size={14} />
      </View>
    </ChoiceMenu>
  );
}

export function FormChoiceGrid({ children }: { children: React.ReactNode }) {
  // A cell's padding is half the gap to the next; the margin takes back the
  // half around the outside.
  return <View className="-m-1 flex-row flex-wrap">{children}</View>;
}

export function FormChoice({
  accessibilityLabel,
  children,
  onPress,
  selected,
}: {
  accessibilityLabel: string;
  children: React.ReactNode;
  onPress: () => void;
  selected: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      className="aspect-square w-[14.28%] p-1 active:opacity-60"
      onPress={onPress}
    >
      {children}
    </Pressable>
  );
}

const WEEKDAYS = [
  { label: "Monday", short: "M", value: "MO" },
  { label: "Tuesday", short: "T", value: "TU" },
  { label: "Wednesday", short: "W", value: "WE" },
  { label: "Thursday", short: "T", value: "TH" },
  { label: "Friday", short: "F", value: "FR" },
  { label: "Saturday", short: "S", value: "SA" },
  { label: "Sunday", short: "S", value: "SU" },
] as const;

export function FormWeekdays({
  onToggle,
  selected,
}: {
  onToggle: (day: (typeof WEEKDAYS)[number]["value"]) => void;
  selected: readonly string[];
}) {
  return (
    <View className="min-h-[52px] flex-row items-center justify-between px-3 py-2">
      {WEEKDAYS.map((day) => {
        const on = selected.includes(day.value);
        return (
          <Pressable
            accessibilityLabel={day.label}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            className={cn(
              "size-10 items-center justify-center rounded-full active:opacity-60",
              on ? "bg-foreground" : VALUE_FILL
            )}
            hitSlop={2}
            key={day.value}
            onPress={() => onToggle(day.value)}
          >
            <Text
              className={cn("text-[15px]", on && "text-background")}
              // The seven circles fill the row, so they can't grow.
              maxFontSizeMultiplier={MAX_TIGHT_TEXT_SCALE}
            >
              {day.short}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function FormStepper({
  accessibilityLabel,
  max,
  onChange,
  value,
}: {
  accessibilityLabel: string;
  max: number;
  onChange: (value: number) => void;
  value: number;
}) {
  const step = (delta: number) =>
    onChange(Math.min(max, Math.max(1, value + delta)));
  return (
    <View
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="adjustable"
      accessibilityValue={{ text: String(value) }}
      accessible
      className={cn(VALUE_FILL, "min-h-9 flex-row items-center rounded-full")}
      onAccessibilityAction={(event) =>
        step(event.nativeEvent.actionName === "increment" ? 1 : -1)
      }
    >
      <Pressable
        className="w-10 items-center justify-center self-stretch active:opacity-50"
        disabled={value <= 1}
        hitSlop={{ bottom: 4, left: 4, top: 4 }}
        onPress={() => step(-1)}
      >
        <Icon
          as={Minus}
          className={value <= 1 ? "text-muted-foreground/50" : undefined}
          size={16}
        />
      </Pressable>
      <Text className="min-w-6 text-center text-[15px]">{value}</Text>
      <Pressable
        className="w-10 items-center justify-center self-stretch active:opacity-50"
        disabled={value >= max}
        hitSlop={{ bottom: 4, right: 4, top: 4 }}
        onPress={() => step(1)}
      >
        <Icon
          as={Plus}
          className={value >= max ? "text-muted-foreground/50" : undefined}
          size={16}
        />
      </Pressable>
    </View>
  );
}

/**
 * iOS wheels are 216pt tall. They sit at the leading edge of their host, so
 * the host gets the wheels' width and is centred in the row.
 */
const WHEEL_SLOT = { alignSelf: "center", height: 216, width: 300 } as const;

export function FormTimePicker({
  minimum,
  onChange,
  value,
}: {
  minimum?: Temporal.PlainTime;
  onChange: (value: Temporal.PlainTime) => void;
  value: Temporal.PlainTime;
}) {
  const { colorScheme } = useColorScheme();
  const [openedAt] = React.useState(() => plainTimeToDate(value));
  if (Platform.OS === "android") {
    return (
      <DateTimePicker
        mode="time"
        onValueChange={(_event, date) => {
          // The clock reports the time it opens at too.
          const picked = dateToPlainTime(date);
          if (!picked.equals(value)) {
            onChange(picked);
          }
        }}
        presentation="inline"
        themeVariant={colorScheme}
        // Given each pick, it would go back from the minutes to the hours.
        value={openedAt}
      />
    );
  }
  return (
    <View style={WHEEL_SLOT}>
      <Host colorScheme={colorScheme} ignoreSafeArea="all" style={{ flex: 1 }}>
        <DatePicker
          displayedComponents={["hourAndMinute"]}
          modifiers={[datePickerStyle("wheel")]}
          onDateChange={(date) => onChange(dateToPlainTime(date))}
          range={minimum ? { start: plainTimeToDate(minimum) } : undefined}
          selection={plainTimeToDate(value)}
        />
      </Host>
    </View>
  );
}

export function FormWheel<TValue extends string>({
  onChange,
  options,
  value,
}: {
  onChange: (value: TValue) => void;
  options: readonly { label: string; value: TValue }[];
  value: TValue;
}) {
  return (
    // Android's picker is a field that opens a menu.
    <View style={Platform.OS === "android" ? { padding: 12 } : WHEEL_SLOT}>
      <Picker onValueChange={onChange} selectedValue={value}>
        {options.map((option) => (
          <Picker.Item
            key={option.value}
            label={option.label}
            value={option.value}
          />
        ))}
      </Picker>
    </View>
  );
}

/**
 * A page's way out, at the left of its header. The inspector's first page
 * has nothing under it to go back to, so it gets ✕; the guard asks first
 * there (`useLeaveGuard`).
 */
export function LeaveButton({ hasChanges = false }: { hasChanges?: boolean }) {
  const router = useRouter();
  const firstPage = React.use(InspectorFirstPageContext);
  const { key } = useRoute();
  // With nothing to lose a pushed page keeps iOS's own Back button, which
  // starts the slide back without waiting for JavaScript. Android's own can
  // ask by itself.
  if (
    firstPage === null
      ? !hasChanges || Platform.OS === "android"
      : firstPage !== key
  ) {
    return null;
  }
  return (
    <Stack.Toolbar placement="left">
      {firstPage === null ? (
        <Stack.Toolbar.Button
          accessibilityLabel="Back"
          icon="chevron.backward"
          onPress={() => askDiscard(() => router.back())}
        />
      ) : (
        <Stack.Toolbar.Button
          accessibilityLabel="Close"
          icon="xmark"
          onPress={() => router.back()}
        />
      )}
    </Stack.Toolbar>
  );
}

export function EditorBar({
  canSave,
  hasChanges,
  name,
  onDelete,
  onSave,
}: {
  canSave: boolean;
  hasChanges: boolean;
  /** "Task", "Event" or "Tag". */
  name: string;
  /** Asks to delete the saved one. Without it, the page adds a new one. */
  onDelete?: () => void;
  onSave: () => void;
}) {
  const noun = name.toLowerCase();
  // ⌘↩ saves while ✓ can be pressed, and Delete asks as ••• does; neither
  // from under a page opened over this one (a tag's tasks).
  const isInView = useIsFocused();
  useShortcuts(
    isInView
      ? {
          ...(canSave ? { save: onSave } : {}),
          ...(onDelete ? { delete: onDelete } : {}),
        }
      : {}
  );
  return (
    <>
      <Stack.Screen
        options={{
          gestureEnabled: !hasChanges,
          title: onDelete ? name : `New ${noun}`,
        }}
      />
      <LeaveButton hasChanges={hasChanges} />
      <Stack.Toolbar placement="right">
        {onDelete ? (
          <Stack.Toolbar.Menu accessibilityLabel="More" icon={BAR_ICONS.more}>
            <Stack.Toolbar.MenuAction
              destructive
              icon="trash"
              onPress={onDelete}
            >
              {`Delete ${noun}`}
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : null}
        <Stack.Toolbar.Button
          accessibilityLabel={onDelete ? `Save ${noun}` : `Add ${noun}`}
          disabled={!canSave}
          icon={BAR_ICONS.save}
          onPress={onSave}
          // A disc of its own in both states, so ••• doesn't change shape.
          separateBackground
          // Filled only when it can be pressed: a filled grey disc on a
          // page with nothing to save read as a button held down.
          variant={canSave ? "prominent" : "plain"}
        />
      </Stack.Toolbar>
    </>
  );
}
