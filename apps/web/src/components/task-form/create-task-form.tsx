import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { CalendarCreateFormInterop } from "../calendar/event-creation/create-form-shared";
import { TaskCreateForm } from "./task-edit-popover";

const NO_TAG_IDS: string[] = [];

export function CreateTaskForm({
  defaultTagIds = NO_TAG_IDS,
  defaultStartDate,
}: {
  defaultTagIds?: string[];
  defaultStartDate: Temporal.PlainDate | null;
}) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<CalendarCreateFormInterop>(null);
  return (
    <Dialog
      onOpenChange={(opens) =>
        opens ? setOpen(true) : formRef.current?.leave?.()
      }
      open={open}
    >
      <DialogTrigger asChild>
        <Button className="size-8" size="icon" variant="ghost">
          <Plus className="size-4" />
          <span className="sr-only">Create Task</span>
        </Button>
      </DialogTrigger>
      {/* Held at its top, so that it grows down as a typed title sets fields. */}
      <DialogContent
        className="top-[12vh] flex max-h-[80vh] translate-y-0 flex-col gap-0 p-0 sm:max-w-[400px]"
        data-editor=""
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">New task</DialogTitle>
        <TaskCreateForm
          createInteropRef={formRef}
          initialValues={{
            startDate: defaultStartDate,
            tagIds: defaultTagIds,
          }}
          onClose={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
