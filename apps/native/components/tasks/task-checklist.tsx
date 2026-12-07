import * as Haptics from "expo-haptics";
import { Menu, Plus } from "lucide-react-native";
import React from "react";
import { Keyboard, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { LinearTransition } from "react-native-reanimated";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { useColor } from "@/hooks/use-color";
import { cn } from "@/lib/utils";

/** An item's circle: smaller than the task's own, which is 26pt. */
const CIRCLE = 22;
/** How wide the handle at an item's trailing edge is to a finger. */
const HANDLE = 44;
const ROW_MOVES = LinearTransition.duration(180);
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

/**
 * The items the notes text holds for these rows: each row with text, then
 * what is being typed in "Add item". A row whose text has been cleared is
 * on screen until its field is left, and is not written.
 */
function writtenItems(rows: Row[], adding: string): ChecklistItem[] {
  const items = adding.trim() ? [...rows, { done: false, text: adding }] : rows;
  return items.flatMap(({ done, text }) =>
    text.trim() ? [{ done, text }] : []
  );
}

/**
 * An item is one line that starts with a letter: text pasted with line
 * breaks is joined up, and space before the first word is dropped.
 */
function oneLine(text: string) {
  return text.replace(/\s*\n\s*/gu, " ").trimStart();
}

/**
 * A task's checklist, on the task's page: a row for each item, with a circle
 * that ticks it, its text to edit and a handle to drag it to another place
 * by, and an "Add item" row. Return in that row adds the item and starts
 * the next. An item whose text is cleared goes when its field is left.
 *
 * The items are lines of the task's notes (`checklist.ts`), so every
 * change here is a change to `description`, and one made at the moment ✓ is
 * tapped is saved with the rest.
 */
export function TaskChecklist({
  description,
  onArrange,
  onChange,
}: {
  /** The task's notes text, which holds the checklist. */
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

  /** Makes what is typed in "Add item" a row, leaving the field empty. */
  function add() {
    const text = adding.trim();
    change(text ? [...rows, ...rowsFor([{ done: false, text }])] : rows, "");
  }

  const { containerRef, copy, gesture, heldId, onRowLayout, order } =
    useRowDrag({
      enabled: rows.length > 1,
      grip: HANDLE,
      // The handle moves nothing else, so a finger on it has the row at once.
      holdMs: 0,
      onMove: ({ from, to }) =>
        change(movedTo(rows, from, to), adding, onArrange),
      run: rows.map(keyOf),
      scroll: useFormScroll(),
    });
  const drawn = order ? inDragOrder(rows, order, keyOf) : rows;
  const held = rows.find((row) => row.key === heldId);

  function itemRow(row: Row) {
    const place = rows.findIndex((each) => each.key === row.key);
    const moveBy = (by: -1 | 1) =>
      change(movedTo(rows, place, place + by), adding, onArrange);
    return (
      <FormItem className="flex-row items-start gap-3 pl-4">
        <Checkbox
          accessibilityLabel={`Done: ${row.text}`}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: row.done }}
          checked={row.done}
          // With the padding, a 44pt target around the 22pt circle, which
          // is level with the text's first line.
          hitSlop={{ left: 16, right: 6 }}
          onCheckedChange={(isDone) => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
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
            it level with the text's first line. VoiceOver moves the row
            with the handle's actions. */}
        <View
          accessibilityActions={[
            ...(place > 0 ? [{ label: "Move up", name: "moveUp" }] : []),
            ...(place < rows.length - 1
              ? [{ label: "Move down", name: "moveDown" }]
              : []),
          ]}
          accessibilityLabel={`Reorder ${row.text}`}
          accessible
          className="items-center justify-center"
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === "moveUp") {
              moveBy(-1);
            }
            if (nativeEvent.actionName === "moveDown") {
              moveBy(1);
            }
          }}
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
              key={row.key}
              // Only a drag slides the rows: an item that grows a line as
              // it is typed moves the rest of the page at once.
              layout={order ? ROW_MOVES : undefined}
              onLayout={(event) => onRowLayout(row.key, event)}
              style={row.key === heldId ? HELD_ROW : undefined}
            >
              {itemRow(row)}
            </Animated.View>
          ))}
          {held ? (
            <RowCopy className="bg-card" copy={copy}>
              {itemRow(held)}
            </RowCopy>
          ) : null}
        </Animated.View>
      </GestureDetector>
      <FormItem className="flex-row items-start gap-3 px-4">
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
