import { Check, Menu, Plus, Trash2, Undo2 } from "lucide-react-native";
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
import type { ChecklistItem } from "@/components/tasks/checklist";
import { readChecklist, writeChecklist } from "@/components/tasks/checklist";
import { FullSwipe, SWIPE_SPRING } from "@/components/tasks/swipe-actions";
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
function rowsFor(items: ChecklistItem[]): Row[] {
  return items.map((item) => {
    lastKey += 1;
    return { ...item, key: String(lastKey) };
  });
}
const keyOf = (row: Row) => row.key;

// A row whose text has been cleared is on screen until its field is left,
// and is not written. What is being typed in "Add item" is.
function writtenItems(rows: Row[], adding: string): ChecklistItem[] {
  const items = adding.trim() ? [...rows, { done: false, text: adding }] : rows;
  return items.flatMap(({ done, text }) =>
    text.trim() ? [{ done, text }] : []
  );
}

/**
 * An item a swipe to the right ticks, or unticks, and one to the left
 * deletes, as a task's row in a list.
 */
function SwipedItem({
  children,
  done,
  enabled,
  onDelete,
  onTick,
}: {
  children: React.ReactNode;
  done: boolean;
  enabled: boolean;
  onDelete: () => void;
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
        onDelete();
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
      renderRightActions={(opened, moved) => (
        <FullSwipe
          className="bg-destructive"
          icon={Trash2}
          label="Delete"
          moved={moved}
          opened={opened}
          side="right"
          tint="text-white"
        />
      )}
    >
      {/* Over what a swipe uncovers. */}
      <View className="bg-card">{children}</View>
    </ReanimatedSwipeable>
  );
}

/** An item is one line: pasted line breaks become spaces. */
function oneLine(text: string) {
  return text.replace(/\s*\n\s*/gu, " ").trimStart();
}

export function TaskChecklist({
  description,
  onArrange,
  onChange,
}: {
  description: string;
  /** As `onChange`, for an item ticked or dragged to another place. */
  onArrange: (description: string) => void;
  onChange: (description: string) => void;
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
  const written = writtenItems(rows, adding);
  if (
    items.length !== written.length ||
    items.some(
      (item, index) =>
        item.text !== written[index]?.text || item.done !== written[index]?.done
    )
  ) {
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
                onDelete={() => {
                  change(
                    rows.filter((each) => each.key !== row.key),
                    adding,
                    onArrange
                  );
                  setIsClosingUp(true);
                }}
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
