"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger asChild>
        <Button className="size-8" size="icon" variant="ghost">
          <Plus className="size-4" />
          <span className="sr-only">Create Task</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Create Task</DialogTitle>
        </DialogHeader>
        {open && (
          <TaskCreateForm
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
            onCreated={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
