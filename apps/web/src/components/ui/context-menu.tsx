import { ContextMenu as ContextMenuPrimitive } from "radix-ui";
import * as React from "react";
import {
  menuItemClassName,
  menuSeparatorClassName,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

function ContextMenu({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Root>) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />;
}

/**
 * The Menu key and Shift+F10 open the menu at the focused control. Not
 * every browser sends them as a `contextmenu` event, and one that does may
 * place it anywhere.
 */
function openFromKeyboard(event: React.KeyboardEvent<HTMLElement>) {
  const isMenuKey =
    event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
  if (!(isMenuKey && event.target instanceof Element)) {
    return;
  }
  event.preventDefault();
  const { bottom, left } = event.target.getBoundingClientRect();
  event.target.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: left,
      clientY: bottom,
    })
  );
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

function ContextMenuTrigger({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      onKeyDown={openFromKeyboard}
      {...props}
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
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

function ContextMenuItem({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Item> & {
  variant?: "default" | "destructive";
}) {
  return (
    <ContextMenuPrimitive.Item
      className={cn(menuItemClassName, className)}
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
      className={cn(menuSeparatorClassName, className)}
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
