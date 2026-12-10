import type { TaskSelectDecoded } from "@kompose/api/routers/task/contract";
import { atom, useAtomValue } from "jotai";
import type { ReactNode } from "react";
import { useRef } from "react";
import { View } from "react-native";
import { carriedAtom } from "@/components/calendar/carry";
import type { DragSession } from "@/components/calendar/drag-session";
import {
  blockDraggingAtom,
  DragSessionContext,
} from "@/components/calendar/drag-session";
import type { TrayGrid } from "@/components/calendar/task-tray";
import {
  DROP_HINTS,
  TrayCarry,
  trayDropAtom,
} from "@/components/calendar/task-tray";
import { RowMenuContext } from "@/components/tasks/task-row";
import { Text } from "@/components/ui/text";
import { useSurfaceClass } from "@/lib/layout";
import { cn } from "@/lib/utils";
import type { BlockMenuHandle } from "@/modules/key-commands";

/**
 * What a task carried out of the sidebar needs of the workspace's calendar,
 * as a tray chip is given it; set by the calendar while it is drawn.
 * `enabled` is off in the views with no grid.
 */
export const sidebarTrayAtom = atom<{
  enabled: boolean;
  grid: TrayGrid;
  session: DragSession;
} | null>(null);

/** A task is carried out of the sidebar, or a block on the calendar beside it. */
export const sidebarDraggingAtom = atom(
  (get) => get(sidebarTrayAtom) !== null && get(blockDraggingAtom)
);

/**
 * What a block carried from the calendar over the sidebar is: a task, which
 * a drop there unschedules ("over"), or an event, which goes back.
 */
export const sidebarDropAtom = atom((get) =>
  get(carriedAtom)?.change.tray ? get(trayDropAtom) : null
);

/**
 * A row of the workspace's sidebar, which a hold carries onto the calendar
 * as a tray chip is carried; let go where it was, it shows the row's menu.
 * Anywhere else, the row as it is.
 */
export function SidebarCarry({
  children,
  task,
}: {
  children: ReactNode;
  task: TaskSelectDecoded;
}) {
  const tray = useAtomValue(sidebarTrayAtom);
  // The row's own height and colour: the chip's card, `h-full`, collapses
  // a list's rows.
  const surface = useSurfaceClass();
  const menu = useRef<BlockMenuHandle>(null);
  if (!tray) {
    return children;
  }
  return (
    <DragSessionContext value={tray.session}>
      <TrayCarry
        className={surface}
        enabled={tray.enabled}
        grid={tray.grid}
        // A new day or time draws it anew, which ends the carry of the
        // task: the calendar draws it now.
        key={`${task.startDate} ${task.startTime}`}
        onPutBack={() => menu.current?.present().catch(() => undefined)}
        task={task}
      >
        {/* With no grid in view, nothing carries the row: a hold opens
            iOS's own menu. */}
        <RowMenuContext value={tray.enabled ? menu : null}>
          {children}
        </RowMenuContext>
      </TrayCarry>
    </DragSessionContext>
  );
}

/** Over the sidebar while a block carried from the calendar is over it. */
export function SidebarDropArea() {
  const drop = useAtomValue(sidebarDropAtom);
  if (!drop) {
    return null;
  }
  // The rows are veiled, so the hint isn't read as about one of them.
  return (
    <View
      className={cn(
        "bg-background/90 absolute inset-2 items-center justify-center rounded-2xl border-2 px-6",
        drop === "over" ? "border-foreground" : "border-border"
      )}
      pointerEvents="none"
    >
      <Text
        className={cn(
          "text-center text-[15px]",
          drop === "over" ? "font-sans-medium" : "text-muted-foreground"
        )}
      >
        {DROP_HINTS[drop]}
      </Text>
    </View>
  );
}
