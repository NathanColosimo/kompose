import { ContextMenu as ContextMenuPrimitive, Slot } from "radix-ui";
import * as React from "react";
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

/**
 * What happens in an editor opened from the trigger isn't on the trigger. React
 * bubbles it there from the editor's portal, and Radix would open the menu for
 * a finger held in the editor's text, and for a right click in it.
 */
function OwnEvents({
  onContextMenu,
  onPointerDown,
  ...props
}: React.ComponentProps<typeof Slot.Root>) {
  const own =
    <E extends React.SyntheticEvent>(handle?: (event: E) => void) =>
    (event: E) => {
      if (event.currentTarget.contains(event.target as Node)) {
        handle?.(event);
      }
    };
  return (
    <Slot.Root
      {...props}
      onContextMenu={own(onContextMenu)}
      onPointerDown={own(onPointerDown)}
    />
  );
}

/** Its child takes the press, as with `asChild`. */
function ContextMenuTrigger({
  children,
  ...props
}: Omit<React.ComponentProps<typeof ContextMenuPrimitive.Trigger>, "asChild">) {
  return (
    <ContextMenuPrimitive.Trigger
      asChild
      data-slot="context-menu-trigger"
      onKeyDown={openFromKeyboard}
      {...props}
    >
      <OwnEvents>{children}</OwnEvents>
    </ContextMenuPrimitive.Trigger>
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
