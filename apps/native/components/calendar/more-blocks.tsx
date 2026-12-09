import {
  Button,
  Host,
  Label,
  Menu,
  Text as MenuText,
  RNHostView,
  Section,
} from "@expo/ui/swift-ui";
import {
  accessibilityHint,
  accessibilityLabel,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Text } from "@/components/ui/text";
import { useIsWorkspace } from "@/lib/layout";
import { MORE_TILE_PT } from "./block-fit";
import { MAX_CALENDAR_TEXT_SCALE, useEventSurface } from "./calendar-blocks";

/**
 * A row of a "+N" tile's list: an event or task's colour, its whole title
 * and its times. Picking it opens it.
 */
export function MoreBlocksRow({
  color,
  done = false,
  onPress,
  time,
  title,
}: {
  /** The dot's colour; the text colour when it has none. */
  color: string | undefined;
  /** A done task has a tick in its dot. */
  done?: boolean;
  onPress: () => void;
  time: string;
  title: string;
}) {
  return (
    <Button modifiers={color ? [tint(color)] : undefined} onPress={onPress}>
      <Label
        systemImage={done ? "checkmark.circle.fill" : "circle.fill"}
        title={title}
      />
      <MenuText>{time}</MenuText>
    </Button>
  );
}

/**
 * "+N" at the right of a group of side-by-side blocks that has more columns
 * than fit (see `shownColumns`): it stands for the blocks left out, over
 * the hours they cover. A tap opens a native menu of every event and task
 * of the group, the ones drawn too, since those are cut short themselves.
 * On a phone the tile is the grey of a control, with its count in its
 * middle: as a white card with the count in a corner it read as an event
 * with no title. In the workspace it is a block of the first one left out,
 * so it reads as the event it stands for, with its count at block text
 * size.
 */
export function MoreBlocks({
  children,
  color,
  count,
  height,
  label,
  left,
  title,
  top,
  zIndex,
}: {
  /** The list's rows; see `MoreBlocksRow`. */
  children: ReactNode;
  /** The first block left out's colour; none for a task without a tag. */
  color: string | undefined;
  /** How many blocks have no column. */
  count: number;
  height: number;
  /** What VoiceOver reads: "3 more events, 9 – 11 AM". */
  label: string;
  left: number;
  /** The list's heading: the hours the group covers. */
  title: string;
  top: number;
  zIndex: number;
}) {
  const isWorkspace = useIsWorkspace();
  const surface = useEventSurface(color);
  return (
    <View
      // The menu opens itself. This takes the touch, so the day under the
      // tile doesn't offer a new event there as well.
      onStartShouldSetResponder={() => true}
      style={{
        height,
        left,
        position: "absolute",
        top,
        width: MORE_TILE_PT,
        zIndex,
      }}
    >
      <Host ignoreSafeArea="all" style={{ flex: 1 }}>
        <Menu
          label={
            <RNHostView boundedByHost matchContents>
              <View
                accessibilityElementsHidden
                className="bg-background h-full rounded-md p-px"
                style={{ height, width: MORE_TILE_PT }}
              >
                {isWorkspace ? (
                  <View
                    className="h-full items-center rounded-[5px] border pt-1"
                    style={{
                      backgroundColor: surface.fill,
                      borderColor: surface.border,
                    }}
                  >
                    <Text
                      className="font-sans-medium text-[12px] leading-[14px]"
                      maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                      numberOfLines={1}
                    >
                      +{count}
                    </Text>
                  </View>
                ) : (
                  <View className="bg-muted h-full items-center justify-center rounded-[5px]">
                    <Text
                      className="font-sans-medium text-[11px] leading-[13px]"
                      maxFontSizeMultiplier={MAX_CALENDAR_TEXT_SCALE}
                      numberOfLines={1}
                    >
                      +{count}
                    </Text>
                  </View>
                )}
              </View>
            </RNHostView>
          }
          // VoiceOver reads the menu's own button, and a double tap opens it.
          modifiers={[
            accessibilityLabel(label),
            accessibilityHint("Lists every event and task at this time"),
          ]}
        >
          <Section title={title}>{children}</Section>
        </Menu>
      </Host>
    </View>
  );
}
