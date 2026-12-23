"use client";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useDiscardQuestion } from "@/hooks/use-discard-question";
import { TaskCreateForm } from "./task-edit-popover";

export function CreateTaskForm({
  defaultDueDate,
  defaultTagIds = [],
  defaultStartDate,
}: {
  /** Null for none; the day after the start when left out. */
  defaultDueDate?: Temporal.PlainDate | null;
  defaultTagIds?: string[];
  defaultStartDate: Temporal.PlainDate | null;
}) {
  const [open, setOpen] = useState(false);
  const hasChangesRef = useRef<(() => boolean) | null>(null);
  const { isAsking, leave, question } = useDiscardQuestion(open, {
    discard: () => setOpen(false),
    hasChanges: () => hasChangesRef.current?.(),
  });
  return (
    <Dialog
      onOpenChange={(nextOpen) => (nextOpen ? setOpen(true) : leave())}
      open={open}
    >
      <DialogTrigger asChild>
        <Button className="size-8" size="icon" variant="ghost">
          <Plus className="size-4" />
          <span className="sr-only">Create Task</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[425px]"
        data-editor=""
      >
        <DialogHeader>
          <DialogTitle>Create Task</DialogTitle>
        </DialogHeader>
        {open && (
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
            onCreated={() => setOpen(false)}
          />
        )}
        {question}
      </DialogContent>
    </Dialog>
  );
}
