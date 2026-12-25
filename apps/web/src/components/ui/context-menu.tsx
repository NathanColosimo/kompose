import { ContextMenu as ContextMenuPrimitive } from "radix-ui";
import * as React from "react";
import { preventClick } from "@/lib/prevent-click";
import { cn } from "@/lib/utils";

/**
 * How far to either side of its point the menu opens, for one that leaves the
 * page free to press (`openContextMenu`).
 */
const GapContext = React.createContext<{
  gap?: number;
  setGap: (gap?: number) => void;
}>({ setGap: () => undefined });

function ContextMenu({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Root>) {
  const [gap, setGap] = React.useState<number>();
  return (
    <GapContext value={{ gap, setGap }}>
      <ContextMenuPrimitive.Root
        data-slot="context-menu"
        modal={gap === undefined}
        {...props}
      />
    </GapContext>
  );
}

/**
 * Opens the menu `target` is in, as a right click at that point does. With a
 * `gap` it's that far to the side of the point, and what it leaves in sight
 * there can be pressed while it's open.
 */
export function openContextMenu(
  target: Element,
  x: number,
  y: number,
  gap?: number
) {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
  });
  target.dispatchEvent(Object.assign(event, { gap }));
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

function ContextMenuTrigger({
  ...props
}: React.ComponentProps<typeof ContextMenuPrimitive.Trigger>) {
  const { setGap } = React.use(GapContext);
  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      // Only `openContextMenu` gives its event a gap.
      onContextMenu={({ nativeEvent }) =>
        setGap((nativeEvent as MouseEvent & { gap?: number }).gap)
      }
      onKeyDown={openFromKeyboard}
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
  const { gap } = React.use(GapContext);
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        className={cn(
          "data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 z-50 max-h-(--radix-context-menu-content-available-height) min-w-36 origin-(--radix-context-menu-content-transform-origin) overflow-y-auto overflow-x-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-closed:animate-out data-open:animate-in data-[state=closed]:overflow-hidden",
          className
        )}
        collisionPadding={{ bottom: 8, top: 8 }}
        data-slot="context-menu-content"
        // The menu closes as a finger lands, so its click would press what
        // was under the menu.
        onPointerDownOutside={({ detail: { originalEvent } }) => {
          if (originalEvent.pointerType === "touch") {
            preventClick();
          }
        }}
        sideOffset={gap ?? 2}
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
