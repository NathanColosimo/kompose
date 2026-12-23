import { useAtomValue } from "jotai";
import { LoadFailed } from "@/components/load-failed";
import { cn } from "@/lib/utils";
import { sidebarLeftOpenAtom } from "@/state/sidebar";
import type { MissingItems } from "./use-day-items";

/** Over the calendar, whose days look free without what's missing. */
export function CalendarMissing({
  className,
  missing: { events, isLoading, tasks: haveTasksFailed },
}: {
  className: string;
  missing: MissingItems;
}) {
  const isListOpen = useAtomValue(sidebarLeftOpenAtom);
  // The open list says it of the tasks.
  const tasks = haveTasksFailed && !isListOpen;
  const hasFailed = events || tasks;
  if (!(hasFailed || isLoading)) {
    return null;
  }
  return (
    <div
      className={cn(
        // Clear of the connection sign, which lies along the bottom below `xl`,
        // even in two lines. Always, so it doesn't move when that comes.
        "pointer-events-none bottom-12 z-20 flex justify-center px-4 xl:bottom-4",
        className
      )}
    >
      <div
        className={cn(
          "bg-popover text-popover-foreground rounded-lg border px-4 py-2 text-sm shadow-lg transition-[opacity,visibility] duration-200 starting:invisible starting:opacity-0",
          // On a good line they come in before this would show.
          hasFailed ? "pointer-events-auto" : "delay-1000"
        )}
      >
        {hasFailed ? (
          <LoadFailed events={events} tasks={tasks} />
        ) : (
          <p role="status">Loading your calendar…</p>
        )}
      </div>
    </div>
  );
}
