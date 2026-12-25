import { ContextMenu as ContextMenuPrimitive } from "radix-ui";
import * as React from "react";
import { preventClick } from "@/lib/prevent-click";
import { cn } from "@/lib/utils";

function ContextMenu({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Root>) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />;
}

/** Opens the menu `target` is in, as a right click at that point does. */
export function openContextMenu(target: Element, x: number, y: number) {
  target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
    })
  );
}

/**
 * The Menu key and Shift+F10 open the menu at the focused control. Not
 * every browser sends them as a `contextmenu` event, and one that does may
 * place it anywhere.
 */
function openFromKeyboard(event: React.KeyboardEvent<HTMLElement>) {
  const isMenuKey =
    event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
  // A key in the editor reaches here through React's tree, from its portal.
  if (
    !(
      isMenuKey &&
      event.target instanceof Element &&
      event.currentTarget.contains(event.target)
    )
  ) {
    return;
  }
  event.preventDefault();
  const { bottom, left } = event.target.getBoundingClientRect();
  openContextMenu(event.target, left, bottom);
}

// Radix restores trigger focus on close. Open the next dialog at that
// point so the menu cannot take focus back from it.
export function useContextMenuActions() {
  const pending = React.useRef<(() => void) | null>(null);

  function afterClose(action: () => void) {
    return () => {
      pending.current = action;
    };
  }

  function onCloseAutoFocus(event: Event) {
    const action = pending.current;
    if (action) {
      event.preventDefault();
      pending.current = null;
      action();
    }
  }

  return { afterClose, onCloseAutoFocus };
}

/** How long a finger holds something before its menu opens, or it's lifted. */
export const HOLD_MS = 400;
/** A finger that has moved less than this is still holding. */
export const HELD_STILL_PX = 8;

function ContextMenuTrigger({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  const holdRef = React.useRef({ timer: 0, x: 0, y: 0 });

  function endHold() {
    window.clearTimeout(holdRef.current.timer);
  }

  function startHold(event: React.PointerEvent) {
    // A second finger on it pinches: only the last timer could be ended.
    endHold();
    const { clientX: x, clientY: y, target } = event;
    // A block's hold is dnd-kit's (ownPresses).
    if (event.pointerType === "mouse" || event.defaultPrevented) {
      return;
    }
    if (!(target instanceof Element && event.currentTarget.contains(target))) {
      // In the editor, a portal whose events reach here through React's tree.
      // Radix's hold would put the menu in its place. Only React's event is
      // marked, or the browser would leave out part of the press.
      event.defaultPrevented = true;
      return;
    }
    // Turns off Radix's own hold, of 0.7 s. A tap still clicks.
    event.preventDefault();
    const timer = window.setTimeout(() => {
      // Not if it left the page with the finger still on it.
      if (target.isConnected) {
        openContextMenu(target, x, y);
        preventClick();
      }
    }, HOLD_MS);
    holdRef.current = { timer, x, y };
  }

  function moveHold({ clientX, clientY }: React.PointerEvent) {
    const { x, y } = holdRef.current;
    if (Math.hypot(clientX - x, clientY - y) >= HELD_STILL_PX) {
      endHold();
    }
  }

  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      onKeyDown={openFromKeyboard}
      onPointerCancel={endHold}
      onPointerDown={startHold}
      onPointerMove={moveHold}
      onPointerUp={endHold}
      {...props}
      // Safari also sends a click when a Control-click has opened the menu.
      onClickCapture={(event) => {
        if (event.ctrlKey && event.currentTarget.dataset.state === "open") {
          event.stopPropagation();
        }
      }}
    />
  );
}

/** Styled as `DropdownMenuContent`. */
function ContextMenuContent({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        className={cn(
          "data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 z-50 max-h-(--radix-context-menu-content-available-height) min-w-36 origin-(--radix-context-menu-content-transform-origin) overflow-y-auto overflow-x-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-closed:animate-out data-open:animate-in data-[state=closed]:overflow-hidden",
          className
        )}
        data-slot="context-menu-content"
        // The menu closes as a finger lands, so its click would press what
        // was under the menu.
        onPointerDownOutside={({ detail: { originalEvent } }) => {
          if (originalEvent.pointerType === "touch") {
            preventClick();
          }
        }}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

/** Styled as `DropdownMenuItem`. */
function ContextMenuItem({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & {
  variant?: "default" | "destructive";
}) {
  return (
    <ContextMenuPrimitive.Item
      className={cn(
        "relative flex min-h-7 cursor-default select-none items-center gap-2 rounded-md px-2 py-1 text-xs/relaxed outline-hidden focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-[disabled]:pointer-events-none data-[variant=destructive]:text-destructive data-[disabled]:opacity-50 data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 [&_svg:not([class*='size-'])]:size-3.5 [&_svg]:pointer-events-none [&_svg]:shrink-0 data-[variant=destructive]:*:[svg]:text-destructive",
        className
      )}
      data-slot="context-menu-item"
      data-variant={variant}
      {...props}
    />
  );
}

function ContextMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Separator>) {
  return (
    <ContextMenuPrimitive.Separator
      className={cn("-mx-1 my-1 h-px bg-border/50", className)}
      data-slot="context-menu-separator"
      {...props}
    />
  );
}

export {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
};
