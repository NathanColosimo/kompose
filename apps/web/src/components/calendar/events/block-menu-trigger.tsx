import type { Event as GoogleEvent } from "@kompose/google-cal/schema";
import {
  Copy,
  MoveVertical,
  SquareArrowOutUpRight,
  Trash2,
} from "lucide-react";
import type { ReactElement, RefObject } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  useContextMenuActions,
} from "@/components/ui/context-menu";
import { PopoverTrigger } from "@/components/ui/popover";

export function BlockMenuTrigger({
  children,
  trigger,
  actions,
}: {
  children: ReactElement;
  trigger: RefObject<HTMLButtonElement | null>;
  actions?: {
    event: GoogleEvent;
    duplicate: () => void;
    delete: () => void;
    resize: () => void;
  };
}) {
  const { afterClose, onCloseAutoFocus } = useContextMenuActions();
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <PopoverTrigger asChild ref={trigger}>
          {children}
        </PopoverTrigger>
      </ContextMenuTrigger>
      <ContextMenuContent onCloseAutoFocus={onCloseAutoFocus}>
        <ContextMenuItem
          onSelect={() => afterClose(() => trigger.current?.click())}
        >
          <SquareArrowOutUpRight />
          Open
        </ContextMenuItem>
        {/* A one-off copy, without guests or conference invitations. */}
        {actions && (actions.event.eventType ?? "default") === "default" ? (
          <ContextMenuItem onSelect={actions.duplicate}>
            <Copy />
            Duplicate
          </ContextMenuItem>
        ) : null}
        {actions?.event.start.dateTime ? (
          <ContextMenuItem onSelect={() => afterClose(actions.resize)}>
            <MoveVertical />
            Resize
          </ContextMenuItem>
        ) : null}
        {actions ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              onSelect={() => afterClose(actions.delete)}
              variant="destructive"
            >
              <Trash2 />
              Delete
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  );
}
