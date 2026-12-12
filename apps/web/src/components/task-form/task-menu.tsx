import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { todayPlainDateAtom } from "@kompose/state/atoms/current-date";
import { useTasks } from "@kompose/state/hooks/use-tasks";
import { useAtomValue } from "jotai";
import { ContextMenu } from "radix-ui";
import type { ReactElement, RefObject } from "react";
import { useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { TaskDeleteContent } from "./task-delete-content";

const itemClass =
  "flex min-h-7 cursor-default select-none items-center rounded-md px-2 text-xs outline-none focus:bg-accent focus:text-accent-foreground";

export function TaskMenu({
  task,
  surface,
  children,
}: {
  task: TaskSelectDecoded;
  surface: "sidebar" | "calendar";
  children: (controls: {
    trigger: RefObject<HTMLButtonElement | null>;
    toggleDone: () => void;
  }) => ReactElement;
}) {
  const { updateTask, deleteTask } = useTasks();
  const today = useAtomValue(todayPlainDateAtom);
  const tomorrow = today.add({ days: 1 });
  const done = task.status === "done";
  const canMove = surface === "sidebar" && !done && !task.seriesMasterId;
  const [deleting, setDeleting] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  function toggleDone() {
    updateTask.mutate({
      id: task.id,
      scope: "this",
      task: { status: done ? "todo" : "done" },
    });
  }
  function move(startDate: Temporal.PlainDate | null) {
    updateTask.mutate({
      id: task.id,
      scope: "this",
      task: startDate ? { startDate } : { startDate: null, startTime: null },
    });
  }
  function restoreFocus(event: Event) {
    event.preventDefault();
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <ContextMenu.Root>
        <ContextMenu.Trigger
          asChild
          onKeyDown={(event) => {
            if (
              !(
                event.key === "ContextMenu" ||
                (event.shiftKey && event.key === "F10")
              )
            ) {
              return;
            }
            if (
              !(
                event.target instanceof HTMLElement &&
                event.currentTarget.contains(event.target)
              )
            ) {
              return;
            }
            event.preventDefault();
            const rect = event.target.getBoundingClientRect();
            event.target.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
              })
            );
          }}
        >
          {children({ trigger, toggleDone })}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content
            className="bg-popover text-popover-foreground ring-foreground/10 z-50 min-w-36 rounded-lg p-1 shadow-md ring-1"
            onCloseAutoFocus={(event) => {
              if (
                deleting ||
                trigger.current?.getAttribute("data-state") === "open"
              ) {
                event.preventDefault();
                return;
              }
              restoreFocus(event);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {surface === "calendar" && (
              <ContextMenu.Item
                className={itemClass}
                onSelect={() => trigger.current?.click()}
              >
                Open
              </ContextMenu.Item>
            )}
            <ContextMenu.Item className={itemClass} onSelect={toggleDone}>
              {done ? "Mark not done" : "Mark done"}
            </ContextMenu.Item>
            {canMove && !task.startDate?.equals(today) && (
              <ContextMenu.Item
                className={itemClass}
                onSelect={() => move(today)}
              >
                Do today
              </ContextMenu.Item>
            )}
            {canMove && !task.startDate?.equals(tomorrow) && (
              <ContextMenu.Item
                className={itemClass}
                onSelect={() => move(tomorrow)}
              >
                Do tomorrow
              </ContextMenu.Item>
            )}
            {canMove && task.startDate && (
              <ContextMenu.Item
                className={itemClass}
                onSelect={() => move(null)}
              >
                Move to Inbox
              </ContextMenu.Item>
            )}
            <ContextMenu.Item
              className="text-destructive focus:bg-destructive/10 flex min-h-7 cursor-default items-center rounded-md px-2 text-xs outline-none select-none"
              onSelect={() => setDeleting(true)}
            >
              Delete
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      <AlertDialog onOpenChange={setDeleting} open={deleting}>
        <TaskDeleteContent
          confirmDelete={(scope) => deleteTask.mutate({ id: task.id, scope })}
          isRecurring={task.seriesMasterId !== null}
          onCloseAutoFocus={restoreFocus}
        />
      </AlertDialog>
    </>
  );
}
