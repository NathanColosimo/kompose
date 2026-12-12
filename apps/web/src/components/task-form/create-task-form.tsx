"use client";

import type { ClientTaskInsertDecoded } from "@kompose/api/routers/task/contract";
import { readChecklist, withNotes } from "@kompose/state/checklist";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { todayPlainDate } from "@kompose/state/temporal-utils";
import { CalendarIcon, Plus, X } from "lucide-react";
import { useCallback, useId, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useHotkeys } from "react-hotkeys-hook";
import { Temporal } from "temporal-polyfill";
import { TagPicker } from "@/components/tags/tag-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DurationPicker } from "@/components/ui/duration-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { TimePicker } from "@/components/ui/time-picker";
import {
  formatPlainDate,
  pickerDateToTemporal,
  temporalToPickerDate,
} from "@/lib/temporal-utils";
import { RecurrenceEditor } from "./recurrence-editor";
import { TaskChecklist } from "./task-checklist";

const EMPTY_TAG_IDS: string[] = [];

const buildDefaultValues = (
  tagIds: string[],
  defaultStartDate?: Temporal.PlainDate,
  defaultDueDate?: Temporal.PlainDate | null
) => {
  const startDate = defaultStartDate ?? todayPlainDate();

  return {
    description: "",
    dueDate:
      defaultDueDate === undefined
        ? startDate.add({ days: 1 })
        : defaultDueDate,
    durationMinutes: 30,
    recurrence: null,
    startDate,
    startTime: null,
    tagIds,
    title: "",
  };
};

export function CreateTaskForm({
  defaultDueDate,
  defaultTagIds = EMPTY_TAG_IDS,
  defaultStartDate,
}: {
  /** Null for none; the day after the start when left out. */
  defaultDueDate?: Temporal.PlainDate | null;
  defaultTagIds?: string[];
  defaultStartDate?: Temporal.PlainDate;
}) {
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const submitted = useRef(false);

  const { createTask } = useTasks();

  const { register, handleSubmit, control, reset, setValue } =
    useForm<ClientTaskInsertDecoded>({
      defaultValues: buildDefaultValues(
        defaultTagIds,
        defaultStartDate,
        defaultDueDate
      ),
    });

  const startDate = useWatch({ control, name: "startDate" });
  const title = useWatch({ control, name: "title" });
  const recurrence = useWatch({ control, name: "recurrence" });
  const description = useWatch({ control, name: "description" }) ?? "";
  const setDescription = (next: string) => setValue("description", next);
  const canSubmit = Boolean(title.trim() && (!recurrence || startDate));

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      submitted.current = false;
      reset(
        buildDefaultValues(defaultTagIds, defaultStartDate, defaultDueDate)
      );
    }
  };

  const onSubmit = useCallback(
    (data: ClientTaskInsertDecoded) => {
      if (
        submitted.current ||
        !data.title.trim() ||
        (data.recurrence && !data.startDate)
      ) {
        return;
      }
      submitted.current = true;
      createTask.mutate(data);
      setOpen(false);
    },
    [createTask]
  );

  useHotkeys(
    "mod+enter",
    (e) => {
      e.preventDefault();
      handleSubmit(onSubmit)();
    },
    { enabled: open, enableOnFormTags: true },
    [handleSubmit, onSubmit, open]
  );

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogTrigger asChild>
        <Button className="size-8" size="icon" variant="ghost">
          <Plus className="size-4" />
          <span className="sr-only">Create Task</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Create Task</DialogTitle>
        </DialogHeader>
        <form className="grid gap-4 py-4" onSubmit={handleSubmit(onSubmit)}>
          <div className="grid gap-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" placeholder="Task title" {...register("title")} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-duration`}>Duration</Label>
            <Controller
              control={control}
              name="durationMinutes"
              render={({ field }) => (
                <DurationPicker
                  className="w-full"
                  id={`${fieldId}-duration`}
                  onChange={(minutes) => field.onChange(minutes)}
                  value={field.value}
                />
              )}
            />
          </div>
          <TaskChecklist
            description={description}
            onArrange={setDescription}
            onChange={setDescription}
          />
          <div className="grid gap-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              onChange={(event) =>
                setDescription(withNotes(description, event.target.value))
              }
              placeholder="Add details..."
              value={readChecklist(description).notes}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${fieldId}-tags`}>Tags</Label>
            <Controller
              control={control}
              name="tagIds"
              render={({ field }) => (
                <TagPicker
                  id={`${fieldId}-tags`}
                  onChange={field.onChange}
                  value={field.value ?? []}
                />
              )}
            />
          </div>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor={`${fieldId}-start-date`}>Start Date</Label>
              <Controller
                control={control}
                name="startDate"
                render={({ field }) => (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        className={`w-full justify-start text-left font-normal ${
                          !field.value && "text-muted-foreground"
                        }`}
                        id={`${fieldId}-start-date`}
                        variant="outline"
                      >
                        <CalendarIcon className="mr-2 size-4" />
                        {field.value ? (
                          formatPlainDate(field.value, { dateStyle: "long" })
                        ) : (
                          <span>Pick a date</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-auto p-0">
                      <Calendar
                        mode="single"
                        onSelect={(date) =>
                          field.onChange(
                            date ? pickerDateToTemporal(date) : null
                          )
                        }
                        selected={
                          field.value
                            ? temporalToPickerDate(field.value)
                            : undefined
                        }
                      />
                      {field.value && (
                        <div className="border-t p-2">
                          <Button
                            className="hover:bg-accent hover:text-accent-foreground w-full gap-2"
                            onClick={() => {
                              field.onChange(null);
                              setValue("startTime", null, {
                                shouldDirty: true,
                              });
                            }}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            <X className="size-4" />
                            Clear date
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                )}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${fieldId}-start-time`}>Start Time</Label>
              <Controller
                control={control}
                name="startTime"
                render={({ field }) => {
                  const value = field.value
                    ? `${String(field.value.hour).padStart(2, "0")}:${String(
                        field.value.minute
                      ).padStart(2, "0")}`
                    : "";

                  return (
                    <TimePicker
                      className="w-full"
                      id={`${fieldId}-start-time`}
                      onChange={(nextValue) => {
                        if (!nextValue) {
                          field.onChange(null);
                          return;
                        }
                        const [hours, minutes] = nextValue
                          .split(":")
                          .map(Number);
                        if (Number.isNaN(hours) || Number.isNaN(minutes)) {
                          return;
                        }
                        field.onChange(
                          Temporal.PlainTime.from({
                            hour: hours,
                            minute: minutes,
                          })
                        );
                      }}
                      placeholder="Pick a time"
                      value={value}
                    />
                  );
                }}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${fieldId}-due-date`}>Due Date</Label>
              <Controller
                control={control}
                name="dueDate"
                render={({ field }) => (
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        className={`w-full justify-start text-left font-normal ${
                          !field.value && "text-muted-foreground"
                        }`}
                        id={`${fieldId}-due-date`}
                        variant="outline"
                      >
                        <CalendarIcon className="mr-2 size-4" />
                        {field.value ? (
                          formatPlainDate(field.value, { dateStyle: "long" })
                        ) : (
                          <span>Pick a date</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-auto p-0">
                      <Calendar
                        mode="single"
                        onSelect={(date) =>
                          field.onChange(
                            date ? pickerDateToTemporal(date) : null
                          )
                        }
                        selected={
                          field.value
                            ? temporalToPickerDate(field.value)
                            : undefined
                        }
                      />
                      {field.value && (
                        <div className="border-t p-2">
                          <Button
                            className="hover:bg-accent hover:text-accent-foreground w-full gap-2"
                            onClick={() => field.onChange(null)}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            <X className="size-4" />
                            Clear date
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                )}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${fieldId}-repeat`}>Repeat</Label>
              <Controller
                control={control}
                name="recurrence"
                render={({ field }) => (
                  <RecurrenceEditor
                    id={`${fieldId}-repeat`}
                    onChange={field.onChange}
                    referenceDate={startDate}
                    value={field.value ?? null}
                  />
                )}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button disabled={!canSubmit} type="submit">
              Create
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
