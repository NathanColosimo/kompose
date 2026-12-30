import type { ChecklistItem } from "@kompose/api/routers/task/contract";
import { oneLine, sameItems, writtenItems } from "@kompose/state/checklist";
import Check from "lucide-react-native/icons/check";
import ListTree from "lucide-react-native/icons/list-tree";
import Menu from "lucide-react-native/icons/menu";
import Plus from "lucide-react-native/icons/plus";
import Trash2 from "lucide-react-native/icons/trash";
import Undo2 from "lucide-react-native/icons/undo-2";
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
import { useColor } from "@/hooks/use-color";
import { impactHaptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/** An item's circle: smaller than the task's own, which is 26pt. */
const CIRCLE = 22;
/** How wide the handle at an item's trailing edge is to a finger. */
const HANDLE = 44;
const HELD_ROW = { opacity: 0 };

/** An item's row. Its key stays with it while rows above come and go. */
interface Row extends ChecklistItem {
  key: string;
}

let lastKey = 0;
/** An item that was in `before` keeps its key there. */
function rowsFor(items: ChecklistItem[], before: Row[] = []): Row[] {
  const count = (list: ChecklistItem[], text: string) =>
    list.filter((item) => item.text === text).length;
  // Only their order tells items with the same words apart, so when one of
  // them came or went, none is known to be the one it was.
  const known = before.filter(
    ({ text }) => count(before, text) === count(items, text)
  );
  return items.map((item) => {
    const row = known.find(({ text }) => text === item.text);
    if (row) {
      known.splice(known.indexOf(row), 1);
      return { ...item, key: row.key };
    }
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
  items,
  onArrange,
  onChange,
  onMakeSubtask,
}: {
  items: ChecklistItem[];
  /** As `onChange`, for an item ticked, swiped away or dragged elsewhere. */
  onArrange: (items: ChecklistItem[]) => void;
  onChange: (items: ChecklistItem[]) => void;
  /** Make a subtask titled as an item, which then leaves the list. */
  onMakeSubtask?: (item: ChecklistItem) => void;
}) {
  const mutedColor = useColor("textMuted");
  const textColor = useColor("text");
  const [rows, setRows] = React.useState(() => rowsFor(items));
  const [adding, setAdding] = React.useState("");
  /** An item was just swiped away: the rest close up over it. */
  const [isClosingUp, setIsClosingUp] = React.useState(false);
  // The checklist changed from outside this card: the task was changed on
  // another device while its page was open.
  const isOutdated = !sameItems(items, writtenItems(rows, adding));

  function change(nextRows: Row[], nextAdding: string, tell = onChange) {
    setIsClosingUp(false);
    setRows(nextRows);
    setAdding(nextAdding);
    const next = writtenItems(nextRows, nextAdding);
    if (!sameItems(next, items)) {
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
      onMove: (dropped, key) => {
        // Into the list as another device left it: under the nearest row
        // above it that is still there. If the row itself is gone or was
        // renamed, nothing moves.
        const now = isOutdated ? rowsFor(items, rows) : rows;
        const others = now.filter((row) => row.key !== key);
        const above = dropped
          .slice(0, dropped.indexOf(key))
          .findLast((each) => others.some((row) => row.key === each));
        change(
          movedTo(
            now,
            now.findIndex((row) => row.key === key),
            others.findIndex((row) => row.key === above) + 1
          ),
          isOutdated ? "" : adding,
          onArrange
        );
      },
      run: rows.map(keyOf),
      scroll: useFormScroll(),
    });
  // While a finger has a row, the list stays as it is under it.
  if (isOutdated && !heldId) {
    setRows(rowsFor(items, rows));
    setAdding("");
  }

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
      <FormItem className="flex-row items-start gap-3 pl-4">
        <Checkbox
          accessibilityLabel={`Done: ${row.text}`}
          checked={row.done}
          // With the padding, a 44pt target around the 22pt circle, which
          // is level with the text's first line.
          hitSlop={{ left: 16, right: 6 }}
          onCheckedChange={(isDone) => {
            impactHaptic("Light");
            changeRow(row.key, { done: isDone }, onArrange);
          }}
          size={CIRCLE}
          style={{ paddingBottom: 7, paddingTop: 15 }}
        />
        <View className="flex-1 py-[11px]">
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
        {/* The card's gesture picks the row up from here. As tall as puts
            it level with the text's first line. */}
        <View
          accessibilityLabel={`Reorder ${row.text}`}
          accessible
          className="items-center justify-center"
          style={{ height: 52, width: HANDLE }}
        >
          <Icon as={Menu} className="text-muted-foreground/60" size={18} />
        </View>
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
        <View
          className="items-center justify-center pt-2"
          style={{ height: 44, width: CIRCLE }}
        >
          <Icon as={Plus} className="text-muted-foreground" size={18} />
        </View>
        <View className="flex-1 py-[11px]">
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
