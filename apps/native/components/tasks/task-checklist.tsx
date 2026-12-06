import * as Haptics from "expo-haptics";
import { Plus } from "lucide-react-native";
import React from "react";
import { Keyboard, View } from "react-native";
import { FormItem, FormSection, FormTextArea } from "@/components/form/form";
import type { ChecklistItem } from "@/components/tasks/checklist";
import { readChecklist, writeChecklist } from "@/components/tasks/checklist";
import { Checkbox } from "@/components/ui/checkbox";
import { Icon } from "@/components/ui/icon";
import { useColor } from "@/hooks/use-color";
import { cn } from "@/lib/utils";

/** An item's circle: smaller than the task's own, which is 26pt. */
const CIRCLE = 22;

/** An item's row. Its key stays with it while rows above come and go. */
interface Row extends ChecklistItem {
  key: number;
}

let lastKey = 0;
function rowsFor(items: ChecklistItem[]): Row[] {
  return items.map((item) => {
    lastKey += 1;
    return { ...item, key: lastKey };
  });
}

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
 * that ticks it and its text to edit, and an "Add item" row. Return in that
 * row adds the item and starts the next. An item whose text is cleared goes
 * when its field is left.
 *
 * The items are lines of the task's notes (`checklist.ts`), so every
 * change here is a change to `description`, and one made at the moment ✓ is
 * tapped is saved with the rest.
 */
export function TaskChecklist({
  description,
  onChange,
  onTick,
}: {
  /** The task's notes text, which holds the checklist. */
  description: string;
  onChange: (description: string) => void;
  /** As `onChange`, for a tap on an item's circle. */
  onTick: (description: string) => void;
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
    key: number,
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

  const done = items.filter((item) => item.done).length;
  return (
    <FormSection
      // No heading over "Add item" alone: every task's page has that row.
      title={
        rows.length > 0 ? `Checklist · ${done}/${items.length}` : undefined
      }
    >
      {rows.map((row) => (
        <FormItem className="flex-row items-start gap-3 px-4" key={row.key}>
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
              changeRow(row.key, { done: isDone }, onTick);
            }}
            size={CIRCLE}
            style={{ paddingBottom: 7, paddingTop: 15 }}
          />
          <View className="flex-1 py-[11px]">
            <FormTextArea
              accessibilityLabel="Checklist item"
              className={cn(
                "font-sans text-[17px]",
                row.done && "line-through"
              )}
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
              onChangeText={(text) =>
                changeRow(row.key, { text: oneLine(text) })
              }
              returnKeyType="done"
              style={{ color: row.done ? mutedColor : textColor }}
              submitBehavior="blurAndSubmit"
              value={row.text}
            />
          </View>
        </FormItem>
      ))}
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
