import {
  closestCenter,
  DndContext,
  useDraggable,
  useDroppable,
} from "@dnd-kit/core";
import { withNotes } from "@kompose/state/checklist";
import { useChecklist } from "@kompose/state/hooks/use-checklist";
import { GripVertical, Plus, X } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Checklist = ReturnType<typeof useChecklist>;
function Item({
  list,
  row,
  index,
}: {
  list: Checklist;
  row: Checklist["rows"][number];
  index: number;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform } =
    useDraggable({ id: row.key });
  const drop = useDroppable({ id: row.key });
  return (
    <div
      className={cn(drop.isOver && "bg-accent rounded")}
      ref={drop.setNodeRef}
    >
      <div
        className={cn(
          "relative flex items-center gap-2",
          transform && "bg-popover z-10 shadow-sm"
        )}
        ref={setNodeRef}
        style={
          transform ? { transform: `translateY(${transform.y}px)` } : undefined
        }
      >
        <Checkbox
          aria-label={`Done: ${row.text}`}
          checked={row.done}
          className="after:inset-x-0"
          onCheckedChange={() => list.tick(row)}
        />
        <textarea
          aria-label="Checklist item"
          className={cn(
            "focus-visible:ring-ring/60 h-8 min-w-0 flex-1 resize-none overflow-hidden rounded px-1 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none",
            row.done && "text-muted-foreground line-through"
          )}
          onBlur={() => list.finish(row)}
          onChange={(e) => list.edit(row.key, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          rows={1}
          value={row.text}
          wrap="off"
        />
        <Button
          aria-label={`Remove ${row.text}`}
          onClick={() => list.remove(row.key)}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <X />
        </Button>
        {list.rows.length > 1 && (
          <Button
            className="cursor-grab touch-none"
            ref={setActivatorNodeRef}
            size="icon-sm"
            type="button"
            variant="ghost"
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${row.text}, ${index + 1} of ${list.rows.length}`}
          >
            <GripVertical />
          </Button>
        )}
      </div>
    </div>
  );
}
export function TaskNotes(props: Parameters<typeof useChecklist>[0]) {
  const list = useChecklist(props);
  const id = useId();
  return (
    <div className="grid min-w-0 gap-2">
      <div data-checklist="">
        {list.rows.length > 0 && (
          <p className="text-muted-foreground text-xs tabular-nums">
            Checklist · {list.done}/{list.total}
          </p>
        )}
        <DndContext
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (over && active.id !== over.id) {
              list.move({
                from: list.rows.findIndex((row) => row.key === active.id),
                to: list.rows.findIndex((row) => row.key === over.id),
              });
            }
          }}
        >
          {list.rows.map((row, index) => (
            <Item index={index} key={row.key} list={list} row={row} />
          ))}
        </DndContext>
        <label className="text-muted-foreground flex items-center gap-2">
          <Plus className="size-4" />
          <textarea
            aria-label="Add checklist item"
            className="text-foreground placeholder:text-muted-foreground focus-visible:ring-ring/60 h-8 min-w-0 flex-1 resize-none overflow-hidden rounded px-1 py-1.5 text-sm focus-visible:ring-2 focus-visible:outline-none"
            onBlur={list.add}
            onChange={(e) => list.typeItem(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                list.add();
              }
            }}
            placeholder={list.rows.length ? "Add item" : "Add checklist item"}
            rows={1}
            value={list.adding}
            wrap="off"
          />
        </label>
      </div>
      <Label className="text-muted-foreground text-xs" htmlFor={id}>
        Notes
      </Label>
      <Textarea
        id={id}
        onChange={(e) =>
          props.onChange(withNotes(props.description, e.target.value))
        }
        placeholder="Add details..."
        value={list.notes}
      />
    </div>
  );
}
