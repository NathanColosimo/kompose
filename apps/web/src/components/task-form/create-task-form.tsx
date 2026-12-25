"use client";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { SheetHandle } from "@/components/sheet-handle";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useDiscardQuestion } from "@/hooks/use-discard-question";
import type { SidebarLeftViewSelection } from "@/state/sidebar";
import {
  sidebarLeftViewSelectionAtom,
  todayListDateAtom,
} from "@/state/sidebar";
import { TaskCreateForm } from "./task-edit-popover";

interface NewTaskDefaults {
  /** Null for none; the day after the start when left out. */
  defaultDueDate?: Temporal.PlainDate | null;
  defaultStartDate: Temporal.PlainDate | null;
  defaultTagIds?: string[];
}

/**
 * A new task lands in the open list: the Inbox holds tasks without a start
 * date, a tag's list starts them today, and Upcoming's + makes a task for
 * tomorrow with no due date, as on the phone.
 */
function newTaskDefaults(
  selection: SidebarLeftViewSelection,
  todayListDate: Temporal.PlainDate,
  today: Temporal.PlainDate
): NewTaskDefaults {
  if (selection.type === "tag") {
    return { defaultStartDate: today, defaultTagIds: [selection.tagId] };
  }
  switch (selection.id) {
    case "inbox":
      return { defaultStartDate: null };
    case "today":
      return { defaultStartDate: todayListDate };
    case "upcoming":
      return { defaultDueDate: null, defaultStartDate: today.add({ days: 1 }) };
    default:
      return selection.id satisfies never;
  }
}

/** A new task for the open list. The trigger is a button that opens it. */
export function CreateTaskForm({ trigger }: { trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const hasChangesRef = useRef<(() => boolean) | null>(null);
  const { isAsking, leave, question } = useDiscardQuestion({
    discard: () => setOpen(false),
    hasChanges: () => hasChangesRef.current?.(),
  });
  const {
    defaultDueDate,
    defaultStartDate,
    defaultTagIds = [],
  } = newTaskDefaults(
    useAtomValue(sidebarLeftViewSelectionAtom),
    useAtomValue(todayListDateAtom),
    useAtomValue(todayPlainDateAtom)
  );
  return (
    <Dialog
      onOpenChange={(nextOpen) => (nextOpen ? setOpen(true) : leave())}
      open={open}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        // In the middle, or as far up as a tablet's keyboard asks.
        className="phone-sheet phone:grid-cols-1 max-h-[calc(var(--visible-height,100dvh)-2rem)] translate-y-[min(-50%,var(--visible-height,100dvh)-50dvh-100%-1rem)] scroll-pb-16 overflow-y-auto sm:max-w-106"
        data-editor=""
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          contentRef.current
            ?.querySelector("textarea")
            ?.focus({ focusVisible: false });
        }}
        overlayClassName="phone-sheet-dim"
        ref={contentRef}
        // Cancel is below.
        showCloseButton={false}
      >
        <SheetHandle />
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
        </DialogHeader>
        <TaskCreateForm
          hasChangesRef={hasChangesRef}
          initialValues={{
            startDate: defaultStartDate,
            // An Inbox task has no dates, as on the phone: due tomorrow,
            // it would turn overdue and leave the Inbox.
            dueDate:
              defaultDueDate === undefined
                ? (defaultStartDate?.add({ days: 1 }) ?? null)
                : defaultDueDate,
            tagIds: defaultTagIds,
          }}
          isAsking={isAsking}
          isClosing={!open}
          onCancel={() => setOpen(false)}
          onCreated={() => setOpen(false)}
        />
        {question}
      </DialogContent>
    </Dialog>
  );
}
