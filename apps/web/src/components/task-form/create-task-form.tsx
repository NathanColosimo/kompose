"use client";
import { todayPlainDate } from "@kompose/state/temporal-utils";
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
  defaultStartDate = todayPlainDate(),
}: {
  /** Null for none; the day after the start when left out. */
  defaultDueDate?: Temporal.PlainDate | null;
  defaultTagIds?: string[];
  defaultStartDate?: Temporal.PlainDate;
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
              dueDate:
                defaultDueDate === undefined
                  ? defaultStartDate.add({ days: 1 })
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
