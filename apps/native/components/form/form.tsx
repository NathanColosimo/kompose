import { MenuView } from "@expo/ui/community/menu";
import { Picker } from "@expo/ui/community/picker";
import { DatePicker, Host } from "@expo/ui/swift-ui";
import { datePickerStyle } from "@expo/ui/swift-ui/modifiers";
import { useNavigation, useRouter } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router/native-stack";
import type { ParamListBase } from "expo-router/react-navigation";
import { useHeaderHeight } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { ChevronsUpDown, Minus, Plus } from "lucide-react-native";
import React from "react";
import type {
  HostInstance,
  TextInputInstance,
  TextInputProps,
} from "react-native";
import {
  Alert,
  Keyboard,
  LayoutAnimation,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  useAnimatedRef,
  useScrollOffset,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Temporal } from "temporal-polyfill";
import type { RowScroll } from "@/components/reorder/use-row-drag";
import { Icon } from "@/components/ui/icon";
import { ScrolledBar } from "@/components/ui/scrolled-bar";
import { Text } from "@/components/ui/text";
import { useShortcuts } from "@/components/workspace/shortcuts";
import { useColor } from "@/hooks/use-color";
import { useColorScheme } from "@/lib/color-scheme-context";
import {
  HOVER,
  InspectorMotionContext,
  useIsInInspector,
  useIsWorkspace,
} from "@/lib/layout";
import { dateToPlainTime, plainTimeToDate } from "@/lib/time-format";
import { cn } from "@/lib/utils";

/**
 * The pieces every editor is built from: sections of rows on a card,
 * value chips, and pickers that open inside their row. See
 * documents/mobile.md, "Forms".
 */

/**
 * Call before a state change that opens or closes part of a form. What is
 * left slides to its new place; what is added or removed shows or goes at
 * once. Faded, a closing picker stayed in sight under the rows sliding over
 * it and under a picker opening in its place.
 */
export function animateFormLayout() {
  LayoutAnimation.configureNext({
    duration: 200,
    update: { type: "easeOut" },
  });
}

/** Scrolls the form so a row is in view; set by the form's scroll view. */
const RevealContext = React.createContext<(row: HostInstance) => void>(
  () => undefined
);

/** Scrolls the form so a row is in view, above the keyboard when it is up. */
export function useFormReveal() {
  return React.useContext(RevealContext);
}

const ScrollContext = React.createContext<RowScroll | null>(null);

/** The form's scroll view, for rows that are dragged to another place in it. */
export function useFormScroll(): RowScroll {
  const scroll = React.useContext(ScrollContext);
  if (!scroll) {
    throw new Error("useFormScroll must be used inside FormScroll");
  }
  return scroll;
}

/** Between building one closed picker and the next. */
const BUILD_GAP_MS = 120;

/**
 * Asks the form to build a closed picker ahead of its first use. Returns
 * the way to take the request back.
 */
const BuildQueueContext = React.createContext<
  (build: () => void) => () => void
>(() => () => undefined);

/**
 * Whether the form's page has come to rest: arrived, and in the inspector
 * slid in (`useBuildQueue`).
 */
const AtRestContext = React.createContext(true);

/**
 * Builds a form's closed pickers one at a time, once its page has arrived.
 * iOS takes 45 to 65 ms to build a wheel and the app stands
 * still meanwhile, so they are built apart, each a pause too short to
 * feel, and none while the page is still sliding in. A page in the
 * inspector has arrived as it is drawn, before the column has slid in, so
 * there it also waits for the column (`InspectorMotionContext`).
 */
function useBuildQueue() {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const waiting = React.useRef<(() => void)[]>([]);
  const isAtRest = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const [hasArrived, setHasArrived] = React.useState(false);
  const motion = React.use(InspectorMotionContext);
  const inInspector = useIsInInspector();
  const isSliding = inInspector && (motion === "held" || motion === "sliding");
  const isReady = hasArrived && !isSliding;

  const buildNext = React.useCallback(() => {
    timer.current = undefined;
    const build = waiting.current.shift();
    if (build) {
      build();
      timer.current = setTimeout(buildNext, BUILD_GAP_MS);
    }
  }, []);

  React.useEffect(() => {
    // Once: the event comes again when a swipe back is let go of.
    const unsubscribe = navigation.addListener("transitionEnd", () => {
      unsubscribe();
      setHasArrived(true);
    });
    return unsubscribe;
  }, [navigation]);

  React.useEffect(() => {
    if (isReady && !isAtRest.current) {
      isAtRest.current = true;
      // The calendar beside the inspector may be laid out again as the
      // column ends its slide; built with it, the first picker put that
      // off (settled 467 to 700 ms after the first frame, against 367 to
      // 400 now).
      if (inInspector) {
        timer.current = setTimeout(buildNext, BUILD_GAP_MS);
      } else {
        buildNext();
      }
    }
  }, [buildNext, inInspector, isReady]);

  React.useEffect(() => () => clearTimeout(timer.current), []);

  const enqueue = React.useCallback(
    (build: () => void) => {
      waiting.current.push(build);
      if (isAtRest.current && timer.current === undefined) {
        timer.current = setTimeout(buildNext, BUILD_GAP_MS);
      }
      return () => {
        waiting.current = waiting.current.filter((each) => each !== build);
      };
    },
    [buildNext]
  );
  return { enqueue, isReady };
}

/**
 * The scroll view of a page. `heading` is the page's own heading, first in
 * its content: the title field of an editor, or a `FormHeading`. Once it has
 * scrolled out, the bar shows `title` in its place (`ScrolledBar`). The
 * content is at least as tall as the room between the bar and the bottom of
 * the screen, so a last section that grows (`FormNotes`) reaches the
 * bottom. The page moves with the keyboard, keeping the field being typed
 * in above it, and when a row opens a picker that reaches below the screen,
 * it scrolls the picker into view.
 */
export function FormScroll({
  children,
  heading,
  title,
}: {
  children: React.ReactNode;
  heading: React.ReactNode;
  title: string;
}) {
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const rowScroll = React.useMemo(
    () => ({
      bars: { bottom: insets.bottom, top: headerHeight },
      offset,
      ref: scroll,
    }),
    [headerHeight, insets.bottom, offset, scroll]
  );
  const headingHeight = useSharedValue(0);
  const queue = useBuildQueue();
  const reveal = React.useCallback(
    (row: HostInstance) => {
      const view = scroll.current;
      if (!view) {
        return;
      }
      const frame = view.getBoundingClientRect();
      const rect = row.getBoundingClientRect();
      // The keyboard covers the foot of the page, which reaches the screen's.
      const bottom = frame.bottom - (Keyboard.metrics()?.height ?? 0);
      // A row taller than the screen shows from its top, under the bar.
      const by = Math.min(
        rect.top - frame.top - headerHeight,
        rect.bottom + 16 - bottom
      );
      if (by > 0) {
        view.scrollTo({ animated: true, y: view.scrollTop + by });
      }
    },
    [headerHeight, scroll]
  );
  return (
    <>
      <Animated.ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerClassName="gap-5 px-4 pt-1"
        // The room between the bars: `grow` would make the content as tall
        // as the screen, and it would always have the bars' height to scroll.
        // The last card ends at the home indicator's strip, which is margin
        // enough; a phone with no strip gets one.
        contentContainerStyle={{
          minHeight: height - headerHeight - insets.bottom,
          paddingBottom: Math.max(16 - insets.bottom, 0),
        }}
        // The bars' heights are insets set here, not ones iOS adds
        // ("automatic"). When the keyboard's frame changes, React Native
        // scrolls a page back to where it was, and the least it lets that
        // be is minus this inset. With iOS's own inset it was 0, so a page
        // at its top went up under the bar, its title behind the buttons.
        contentInset={{ bottom: insets.bottom, top: headerHeight }}
        contentInsetAdjustmentBehavior="never"
        contentOffset={{ x: 0, y: -headerHeight }}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        ref={scroll}
        scrollIndicatorInsets={{ bottom: insets.bottom, top: headerHeight }}
        scrollToOverflowEnabled
      >
        <BuildQueueContext value={queue.enqueue}>
          <AtRestContext value={queue.isReady}>
            <RevealContext value={reveal}>
              <ScrollContext value={rowScroll}>
                <View
                  onLayout={(event) =>
                    headingHeight.set(event.nativeEvent.layout.height)
                  }
                >
                  {heading}
                </View>
                {children}
              </ScrollContext>
            </RevealContext>
          </AtRestContext>
        </BuildQueueContext>
      </Animated.ScrollView>
      <ScrolledBar
        headingHeight={headingHeight}
        scrollRef={scroll}
        title={title}
      />
    </>
  );
}

const CARD = "bg-card overflow-hidden rounded-[20px]";

/**
 * A card of items with a hairline between each, an optional heading above
 * and a note below. Editors and Settings pages are both made of these.
 */
export function FormSection({
  children,
  footer,
  title,
}: {
  children: React.ReactNode;
  footer?: string;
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
        <Text className="text-muted-foreground px-4 text-[13px] leading-snug">
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

/** One item of a section: anything, under the hairline that separates it. */
export function FormItem({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <View>
      <View
        className="bg-border ml-4"
        style={{ height: StyleSheet.hairlineWidth }}
      />
      <View className={className}>{children}</View>
    </View>
  );
}

/**
 * A card that is one centred red button: Delete at the end of an editor,
 * Sign out on the Account page.
 */
export function FormDestructiveButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <FormSection>
      <FormItem>
        <Pressable
          accessibilityRole="button"
          className="min-h-[52px] items-center justify-center active:opacity-60"
          onPress={onPress}
        >
          <Text className="text-destructive text-[17px]">{label}</Text>
        </Pressable>
      </FormItem>
    </FormSection>
  );
}

/**
 * A text field that grows with its text. A hidden copy of the text sets its
 * height, with room to spare: sized by its own measure, the iOS text view
 * comes out a few points short and drops its last line, because React
 * Native measures text without the font's leading and the text view draws
 * with it. Letting the field scroll instead would take the form's scroll.
 * `className` sets the font and its size, and no
 * line height: the copy's has to stay a little taller than the field's.
 * The placeholder is in the regular weight whatever the font, so in a
 * heavier field it doesn't read as text that was typed.
 *
 * `focusOnOpen` gives the field the keyboard as its page starts to slide
 * in. `autoFocus` takes it while the field is being built, and iOS then
 * brings the keyboard up before it starts the slide: a New task answered
 * the tap 20 to 30 ms later, and the first of a launch about 100 ms later.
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
  /** Takes the height its parent has left, and a tap anywhere in it. */
  fill?: boolean;
  focusOnOpen?: boolean;
  value: string;
}) {
  const placeholderColor = useColor("textMuted");
  const textColor = useColor("text");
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
        importantForAccessibility="no"
      >
        {/* The zero-width space gives an empty last line its height. */}
        {`${props.value || props.placeholder || ""}\u200b`}
      </Text>
      <TextInput
        className={cn("absolute inset-0", font)}
        multiline
        placeholderTextColor={placeholderColor}
        ref={field}
        // A drag that starts on the field scrolls the page. By default the
        // field keeps the touch, and takes the keyboard when a drag ends
        // inside it, as most do in a title or notes as tall as the screen.
        rejectResponderTermination={false}
        scrollEnabled={false}
        selectionColor={textColor}
        style={{ color: textColor }}
        {...props}
      />
    </View>
  );
}

/**
 * The heading of a page that only shows something: its title, large, and
 * under it the lines that say when. A page that edits has its title field
 * here instead.
 */
export function FormHeading({
  lines,
  title,
}: {
  lines: string[];
  title: string;
}) {
  return (
    <View className="gap-1 px-1">
      <Text
        accessibilityRole="header"
        className="font-sans-medium text-[26px]"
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

/**
 * The notes of a task or an event, last on its page. On a page shorter
 * than the screen the card takes the height that is left, so the page ends
 * in room to write and not in bare background. On a longer one it is as
 * tall as its text, two lines at least: an empty card five lines tall at
 * the end of a long page was space nothing used. All of the card is the
 * field. In the inspector, a tall column beside the calendar, it is a few
 * lines tall and grows with its text instead.
 */
export function FormNotes({
  onChangeText,
  value,
}: {
  onChangeText: (value: string) => void;
  value: string;
}) {
  const inInspector = useIsInInspector();
  return (
    <View
      className={cn(
        CARD,
        "px-4 py-3",
        inInspector ? "min-h-[160px]" : "min-h-[72px] grow"
      )}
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

/**
 * Under a title that is read as it's typed: what it will be saved as, when
 * that isn't what was typed. The field itself keeps the typed text, so
 * nothing moves under the cursor. `children` follow on the same line.
 */
export function FormTitleReading({
  children,
  saved,
  typed,
}: {
  children?: React.ReactNode;
  saved: string;
  typed: string;
}) {
  // A capital letter alone isn't worth a line.
  const savesAs =
    saved !== "" && saved.toLowerCase() !== typed.trim().toLowerCase();
  if (!(savesAs || children)) {
    return null;
  }
  return (
    <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1 pt-3">
      {savesAs ? (
        <Text className="text-muted-foreground text-[13px]">
          {`Saves as “${saved}”`}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/**
 * A label on the left and its controls on the right. `children` go under
 * the row, inside it: the place for the `FormDrawer` of each picker the row
 * opens.
 */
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
  return (
    <FormItem>
      {/* Clipped: a picker is uncovered as its row grows. */}
      <View className="overflow-hidden" ref={row}>
        <View className="min-h-[52px] flex-row items-center justify-between gap-3 py-2 pr-3 pl-4">
          <Text className="shrink-0 text-[17px]">{label}</Text>
          <View className="shrink flex-row flex-wrap items-center justify-end gap-2">
            {trailing}
          </View>
        </View>
        {/* Laid out again when a picker opens or changes height. */}
        <View
          onLayout={(event) => {
            if (event.nativeEvent.layout.height > 0 && row.current) {
              reveal(row.current);
            }
          }}
        >
          {children}
        </View>
      </View>
    </FormItem>
  );
}

/**
 * A picker's place under its row, with whatever goes with the picker. Its
 * content is built while it is closed and kept, clipped to no height, so
 * opening it only uncovers what is there: built with its row, a wheel
 * held the app still for 45 to 65 ms just as the row began to open,
 * and the row then showed most of the way open in one step. A drawer opened
 * before the form has built it is built then.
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
  React.useEffect(() => enqueue(() => setIsBuilt(true)), [enqueue]);
  return (
    <View
      accessibilityElementsHidden={!open}
      className="overflow-hidden"
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      pointerEvents={open ? "auto" : "none"}
      style={open ? undefined : { height: 0 }}
    >
      {isBuilt ? children : null}
    </View>
  );
}

/**
 * The fill of a pill or circle that holds a value. In dark the theme's
 * `secondary` is two points of lightness off the card and a pill on it
 * could hardly be seen, so dark takes `accent`, as far off the card there
 * as `secondary` is in light.
 */
export const VALUE_FILL = "bg-secondary dark:bg-accent";

/**
 * A value in a pill. `active` is for the chip whose picker is open, or a
 * choice that is on. 36pt tall; the slop makes the target 44pt.
 */
export function FormChip({
  accessibilityLabel,
  active = false,
  children,
  muted = false,
  onPress,
}: {
  accessibilityLabel?: string;
  active?: boolean;
  children: React.ReactNode;
  /** A placeholder such as "None", drawn quieter than a value. */
  muted?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      className={cn(
        "h-9 flex-row items-center gap-1.5 rounded-full px-3.5 active:opacity-60",
        active ? "bg-foreground" : VALUE_FILL
      )}
      hitSlop={4}
      onPress={onPress}
      style={HOVER}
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

/** A choice a native menu offers; a `color` shows as a dot beside it. */
export interface MenuOption<TValue extends string> {
  color?: string;
  label: string;
  value: TValue;
}

/**
 * A native menu of `options`, the current one checked, that a tap on
 * `children` opens.
 */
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

/**
 * A chip that opens a native menu of choices, the current one checked. An
 * option with a `color` shows it as a dot, in the chip and in the menu.
 * Its menu is built once the page is at rest (or on a first tap before):
 * each is a SwiftUI host, and a page's five took about 25 ms of the frame
 * its page opened in.
 */
export function FormMenu<TValue extends string>({
  accessibilityLabel,
  label,
  onChange,
  options,
  value,
}: {
  accessibilityLabel: string;
  /** What the chip shows; the chosen option's own label when left out. */
  label?: string;
  onChange: (value: TValue) => void;
  options: readonly MenuOption<TValue>[];
  value: TValue;
}) {
  const chosen = options.find((option) => option.value === value);
  const atRest = React.use(AtRestContext);
  const [isBuilt, setIsBuilt] = React.useState(atRest);
  if (atRest && !isBuilt) {
    setIsBuilt(true);
  }
  const chip = (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityValue={{ text: label ?? chosen?.label }}
      accessible
      className={cn(
        VALUE_FILL,
        "h-9 flex-row items-center gap-1.5 rounded-full pr-2.5 pl-3.5"
      )}
    >
      {chosen?.color ? (
        <View
          className="size-2.5 rounded-full"
          style={{ backgroundColor: chosen.color }}
        />
      ) : null}
      <Text className="shrink text-[15px]" numberOfLines={1}>
        {label ?? chosen?.label}
      </Text>
      <Icon as={ChevronsUpDown} className="text-muted-foreground" size={14} />
    </View>
  );
  if (!isBuilt) {
    return <Pressable onPress={() => setIsBuilt(true)}>{chip}</Pressable>;
  }
  return (
    <ChoiceMenu onChange={onChange} options={options} value={value}>
      {chip}
    </ChoiceMenu>
  );
}

/**
 * Circles to choose one of, seven to a row. A circle is as wide as it takes
 * for the seven to reach both edges of the card (43pt on a 402pt phone), so
 * no part of a column is left over at the right.
 */
export function FormChoiceGrid({ children }: { children: React.ReactNode }) {
  // A cell's padding is half the gap to the next; the margin takes back the
  // half around the outside.
  return <View className="-m-1 flex-row flex-wrap">{children}</View>;
}

/** One choice of a grid. `children` is its circle; the whole cell is the target. */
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

/**
 * The days of the week as seven circles, the chosen ones filled. Days are
 * the two-letter codes a repeat rule uses ("MO").
 */
export function FormWeekdays({
  onToggle,
  selected,
}: {
  onToggle: (day: (typeof WEEKDAYS)[number]["value"]) => void;
  selected: readonly string[];
}) {
  // The workspace's inspector can be narrower than a phone (a 13-inch iPad
  // upright, beside a week): the days share the row, up to their size.
  const fits = useIsWorkspace();
  return (
    <View
      className={cn(
        "min-h-[52px] flex-row items-center justify-between px-3 py-2",
        fits && "gap-1"
      )}
    >
      {WEEKDAYS.map((day) => {
        const on = selected.includes(day.value);
        return (
          <Pressable
            // "T" and "S" each stand for two days.
            accessibilityLabel={day.label}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            className={cn(
              "items-center justify-center rounded-full active:opacity-60",
              fits ? "aspect-square max-w-10 flex-1" : "size-10",
              on ? "bg-foreground" : VALUE_FILL
            )}
            hitSlop={2}
            key={day.value}
            onPress={() => onToggle(day.value)}
          >
            <Text className={cn("text-[15px]", on && "text-background")}>
              {day.short}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A whole number with minus and plus, so a wrong value can't be typed. */
export function FormStepper({
  accessibilityLabel,
  max,
  min = 1,
  onChange,
  value,
}: {
  accessibilityLabel: string;
  max: number;
  min?: number;
  onChange: (value: number) => void;
  value: number;
}) {
  const step = (delta: number) =>
    onChange(Math.min(max, Math.max(min, value + delta)));
  return (
    <View
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="adjustable"
      accessibilityValue={{ text: String(value) }}
      accessible
      className={cn(VALUE_FILL, "h-9 flex-row items-center rounded-full")}
      onAccessibilityAction={(event) =>
        step(event.nativeEvent.actionName === "increment" ? 1 : -1)
      }
    >
      <Pressable
        className="h-9 w-10 items-center justify-center active:opacity-50"
        disabled={value <= min}
        hitSlop={{ bottom: 4, left: 4, top: 4 }}
        onPress={() => step(-1)}
      >
        <Icon
          as={Minus}
          className={value <= min ? "text-muted-foreground/50" : undefined}
          size={16}
        />
      </Pressable>
      <Text className="min-w-6 text-center text-[15px]">{value}</Text>
      <Pressable
        className="h-9 w-10 items-center justify-center active:opacity-50"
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
 * iOS wheels are 216pt tall. They hug their content and sit at the leading
 * edge of their host, so the host gets the wheels' width and is centred in
 * the row.
 */
const WHEEL_SLOT = { alignSelf: "center", height: 216, width: 300 } as const;

/** The iOS time wheels, in a row's drawer. */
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

/** A wheel of choices, in a row's drawer. */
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
    <View style={WHEEL_SLOT}>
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
 * An editor page's Back while it has changes, which asks before they go.
 * With nothing to lose the page keeps iOS's own Back button, which starts the
 * slide back without waiting for JavaScript.
 */
function DiscardChangesBack({ hasChanges }: { hasChanges: boolean }) {
  const router = useRouter();
  if (!hasChanges) {
    return null;
  }
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        accessibilityLabel="Back"
        icon="chevron.backward"
        onPress={() =>
          Alert.alert("Discard changes?", undefined, [
            { style: "cancel", text: "Keep editing" },
            {
              onPress: () => router.back(),
              style: "destructive",
              text: "Discard",
            },
          ])
        }
      />
    </Stack.Toolbar>
  );
}

/**
 * A page's way out, at the left of its header: Close in the inspector
 * beside the workspace, where Esc and ⌘W do the same. On a phone the page
 * keeps Back, which asks first while it `hasChanges` (`DiscardChangesBack`).
 */
export function LeaveButton({
  hasChanges = false,
  onPress,
}: {
  hasChanges?: boolean;
  onPress: () => void;
}) {
  const inInspector = useIsInInspector();
  // ⌘W too, File's Close Page, as a document's window closes.
  useShortcuts({ close: onPress, "close-page": onPress });
  if (!inInspector) {
    return <DiscardChangesBack hasChanges={hasChanges} />;
  }
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Button
        accessibilityLabel="Close"
        icon="xmark"
        onPress={onPress}
      />
    </Stack.Toolbar>
  );
}
