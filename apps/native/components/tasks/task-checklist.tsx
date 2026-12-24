import type { ChecklistItem } from "@kompose/state/checklist";
import {
  oneLine,
  readChecklist,
  sameItems,
  writeChecklist,
  writtenItems,
} from "@kompose/state/checklist";
import {
  Check,
  ListTree,
  Menu,
  Plus,
  Trash2,
  Undo2,
} from "lucide-react-native";
import React from "react";
import { Keyboard, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated from "react-native-reanimated";
import {
  FormItem,
  FormSection,
  FormTextArea,
  useFormScroll,
} from "@/components/form/form";
import { inDragOrder, movedTo } from "@/components/reorder/row-slots";
import { RowCopy, useRowDrag } from "@/components/reorder/use-row-drag";
import {
  FullSwipe,
  SWIPE_ACTION_WIDTH,
  SWIPE_SPRING,
  SwipeAction,
} from "@/components/tasks/swipe-actions";
import { ROW_LEAVES, ROW_MOVES } from "@/components/tasks/task-row";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useColor } from "@/hooks/use-color";
import { impactHaptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/** An item's circle: smaller than the task's own, which is 26pt. */
const CIRCLE = 22;
/** How wide the handle at an item's trailing edge is to a finger. */
const HANDLE = 44;
/** Android draws a line of text 3 points higher in its field than iOS. */
const TEXT = "flex-1 py-[11px] android:pt-3.5 android:pb-2";
const HELD_ROW = { opacity: 0 };

/** What stands beside an item's text, level with its first line at any size. */
function BesideText({ children }: { children: React.ReactNode }) {
  return (
    <View className="flex-row items-center pt-3.5 pb-2">
      {/* As tall as the text's line. */}
      <Text aria-hidden className="w-0 text-[17px] leading-[1.42]">
        {"\u200b"}
      </Text>
      {/* A finger's target may be taller than the line. */}
      <View className="-my-3">{children}</View>
    </View>
  );
}

/** An item's row. Its key stays with it while rows above come and go. */
interface Row extends ChecklistItem {
  key: string;
}

let lastKey = 0;
function rowsFor(items: ChecklistItem[]): Row[] {
  return items.map((item) => {
    lastKey += 1;
    return { ...item, key: String(lastKey) };
  });
}
const keyOf = (row: Row) => row.key;

/**
 * An item a swipe to the right ticks, or unticks, and one to the left
 * deletes, as a task's row in a list. Where the item can become a subtask,
 * a swipe to the left shows Subtask and Delete instead, as a task row shows
 * its buttons.
 */
function SwipedItem({
  children,
  done,
  enabled,
  onDelete,
  onMakeSubtask,
  onTick,
}: {
  children: React.ReactNode;
  done: boolean;
  enabled: boolean;
  onDelete: () => void;
  onMakeSubtask?: () => void;
  onTick: () => void;
}) {
  const swipeable = React.useRef<SwipeableMethods>(null);
  return (
    <ReanimatedSwipeable
      animationOptions={SWIPE_SPRING}
      enabled={enabled}
      onSwipeableWillOpen={(direction) => {
        if (direction === "right") {
          // The item stays: it comes back ticked.
          onTick();
          swipeable.current?.close();
          return;
        }
        if (!onMakeSubtask) {
          onDelete();
        }
      }}
      overshootFriction={8}
      ref={swipeable}
      renderLeftActions={(opened, moved) => (
        <FullSwipe
          icon={done ? Undo2 : Check}
          label={done ? "Not done" : "Done"}
          moved={moved}
          opened={opened}
          side="left"
        />
      )}
      renderRightActions={(opened, moved) =>
        onMakeSubtask ? (
          <View className="flex-row">
            <SwipeAction
              className="bg-foreground"
              icon={ListTree}
              label="Subtask"
              onPress={onMakeSubtask}
              opened={opened}
              shownBy={0.9}
              shownFrom={0.45}
              tint="text-background"
            />
            <SwipeAction
              className="bg-destructive"
              icon={Trash2}
              label="Delete"
              onPress={onDelete}
              opened={opened}
              shownBy={0.45}
              shownFrom={0.05}
              tint="text-white"
            />
          </View>
        ) : (
          <FullSwipe
            className="bg-destructive"
            icon={Trash2}
            label="Delete"
            moved={moved}
            opened={opened}
            side="right"
            tint="text-white"
          />
        )
      }
      rightThreshold={onMakeSubtask ? SWIPE_ACTION_WIDTH * 0.6 : undefined}
    >
      {/* Over what a swipe uncovers. */}
      <View className="bg-card">{children}</View>
    </ReanimatedSwipeable>
  );
}

export function TaskChecklist({
  description,
  onArrange,
  onChange,
  onMakeSubtask,
}: {
  description: string;
  /** As `onChange`, for an item ticked or dragged to another place. */
  onArrange: (description: string) => void;
  onChange: (description: string) => void;
  /** Make a subtask titled as an item, which then leaves the list. */
  onMakeSubtask?: (item: ChecklistItem) => void;
}) {
  const { items, notes } = readChecklist(description);
  const mutedColor = useColor("textMuted");
  const textColor = useColor("text");
  const [rows, setRows] = React.useState(() => rowsFor(items));
  const [adding, setAdding] = React.useState("");
  /** An item was just swiped away: the rest close up over it. */
  const [isClosingUp, setIsClosingUp] = React.useState(false);

  // The checklist changed from outside this card: the task was changed on
  // another device while its page was open.
  if (!sameItems(items, writtenItems(rows, adding))) {
    setRows(rowsFor(items));
    setAdding("");
  }

  function change(nextRows: Row[], nextAdding: string, tell = onChange) {
    setIsClosingUp(false);
    setRows(nextRows);
    setAdding(nextAdding);
    const next = writeChecklist(writtenItems(nextRows, nextAdding), notes);
    if (next !== description) {
      tell(next);
    }
  }

  function changeRow(
    key: string,
    changed: Partial<ChecklistItem>,
    tell = onChange
  ) {
    change(
      rows.map((row) => (row.key === key ? { ...row, ...changed } : row)),
      adding,
      tell
    );
  }

  function add() {
    const text = adding.trim();
    change(text ? [...rows, ...rowsFor([{ done: false, text }])] : rows, "");
  }

  const { containerRef, copy, gesture, heldId, onRowLayout, order } =
    useRowDrag({
      enabled: rows.length > 1,
      grip: HANDLE,
      onMove: ({ from, to }) =>
        change(movedTo(rows, from, to), adding, onArrange),
      run: rows.map(keyOf),
      scroll: useFormScroll(),
    });
  const drawn = order ? inDragOrder(rows, order, keyOf) : rows;
  const held = rows.find((row) => row.key === heldId);

  function remove(row: Row) {
    change(
      rows.filter((each) => each.key !== row.key),
      adding,
      onArrange
    );
    setIsClosingUp(true);
  }

  function itemRow(row: Row) {
    return (
      <FormItem className="ios:min-h-[52px] flex-row items-start gap-3 pl-4">
        <BesideText>
          <Checkbox
            accessibilityLabel={`Done: ${row.text}`}
            checked={row.done}
            // With the padding, a 44pt target around the 22pt circle.
            hitSlop={{ left: 16, right: 6, top: 4 }}
            onCheckedChange={(isDone) => {
              impactHaptic("Light");
              changeRow(row.key, { done: isDone }, onArrange);
            }}
            size={CIRCLE}
            style={{ paddingBottom: 9, paddingTop: 9 }}
          />
        </BesideText>
        <View className={TEXT}>
          <FormTextArea
            accessibilityLabel="Checklist item"
            className={cn("font-sans text-[17px]", row.done && "line-through")}
            onBlur={() => {
              const text = row.text.trim();
              change(
                text
                  ? rows.map((each) =>
                      each.key === row.key ? { ...each, text } : each
                    )
                  : rows.filter((each) => each.key !== row.key),
                adding
              );
            }}
            onChangeText={(text) => changeRow(row.key, { text: oneLine(text) })}
            returnKeyType="done"
            style={{ color: row.done ? mutedColor : textColor }}
            submitBehavior="blurAndSubmit"
            value={row.text}
          />
        </View>
        {/* The card's gesture picks the row up from here. */}
        <BesideText>
          <View
            accessibilityLabel={`Reorder ${row.text}`}
            accessible
            className="items-center justify-center"
            style={{ height: 44, width: HANDLE }}
          >
            <Icon as={Menu} className="text-muted-foreground/60" size={18} />
          </View>
        </BesideText>
      </FormItem>
    );
  }

  const done = items.filter((item) => item.done).length;
  return (
    <FormSection
      // No heading over "Add item" alone: every task's page has that row.
      title={
        rows.length > 0 ? `Checklist · ${done}/${items.length}` : undefined
      }
    >
      <GestureDetector gesture={gesture}>
        <Animated.View ref={containerRef}>
          {drawn.map((row) => (
            <Animated.View
              exiting={ROW_LEAVES}
              key={row.key}
              // Only a drag or a swiped-away item slides the rows: an item
              // that grows a line as it is typed moves the rest of the page
              // at once.
              layout={order || isClosingUp ? ROW_MOVES : undefined}
              onLayout={(event) => onRowLayout(row.key, event)}
              style={row.key === heldId ? HELD_ROW : undefined}
            >
              <SwipedItem
                done={row.done}
                enabled={!order}
                onDelete={() => remove(row)}
                onMakeSubtask={
                  onMakeSubtask && row.text.trim()
                    ? () => {
                        onMakeSubtask({
                          done: row.done,
                          text: row.text.trim(),
                        });
                        remove(row);
                      }
                    : undefined
                }
                onTick={() =>
                  changeRow(row.key, { done: !row.done }, onArrange)
                }
              >
                {itemRow(row)}
              </SwipedItem>
            </Animated.View>
          ))}
          {held ? (
            <RowCopy className="bg-card" copy={copy}>
              {itemRow(held)}
            </RowCopy>
          ) : null}
        </Animated.View>
      </GestureDetector>
      <FormItem className="flex-row items-start gap-3 px-4" revealWhenFocused>
        <BesideText>
          <View className="items-center" style={{ width: CIRCLE }}>
            <Icon as={Plus} className="text-muted-foreground" size={18} />
          </View>
        </BesideText>
        <View className={TEXT}>
          <FormTextArea
            accessibilityLabel="Add checklist item"
            className="font-sans text-[17px]"
            onBlur={add}
            onChangeText={(text) => change(rows, oneLine(text))}
            onSubmitEditing={() => {
              // Return on an empty row ends the list.
              if (!adding.trim()) {
                Keyboard.dismiss();
              }
              add();
            }}
            placeholder={rows.length > 0 ? "Add item" : "Add checklist item"}
            returnKeyType="next"
            submitBehavior="submit"
            value={adding}
          />
        </View>
      </FormItem>
    </FormSection>
  );
}
