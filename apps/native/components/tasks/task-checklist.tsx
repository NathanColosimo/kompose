import { useChecklist } from "@kompose/state/hooks/use-checklist";
import { Menu, Plus } from "lucide-react-native";

import { Keyboard, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import {
  FormItem,
  FormSection,
  FormTextArea,
  useFormScroll,
} from "@/components/form/form";
import { inDragOrder } from "@/components/reorder/row-slots";
import { RowCopy, useRowDrag } from "@/components/reorder/use-row-drag";
import { ROW_MOVES } from "@/components/tasks/task-row";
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

type Row = ReturnType<typeof useChecklist>["rows"][number];
const keyOf = (row: Row) => row.key;
export function TaskChecklist(props: Parameters<typeof useChecklist>[0]) {
  const mutedColor = useColor("textMuted");
  const textColor = useColor("text");
  const { rows, adding, add, move, edit, tick, finish, typeItem, done, total } =
    useChecklist(props);
  const { containerRef, copy, gesture, heldId, onRowLayout, order } =
    useRowDrag({
      enabled: rows.length > 1,
      grip: HANDLE,
      onMove: move,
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
          onCheckedChange={() => {
            impactHaptic("Light");
            tick(row);
          }}
          size={CIRCLE}
          style={{ paddingBottom: 7, paddingTop: 15 }}
        />
        <View className="flex-1 py-[11px]">
          <FormTextArea
            accessibilityLabel="Checklist item"
            className={cn("font-sans text-[17px]", row.done && "line-through")}
            onBlur={() => finish(row)}
            onChangeText={(text) => edit(row.key, text)}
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

  return (
    <FormSection
      // No heading over "Add item" alone: every task's page has that row.
      title={rows.length > 0 ? `Checklist · ${done}/${total}` : undefined}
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
            onChangeText={typeItem}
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
