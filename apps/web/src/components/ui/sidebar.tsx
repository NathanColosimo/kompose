"use client";

import { useAtomValue } from "jotai";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isNarrowViewportAtom, SIDEBAR_RIGHT_WIDTH } from "@/state/sidebar";

function SidebarProvider({ className, ...props }: ComponentProps<"div">) {
  return (
    <TooltipProvider>
      <div
        className={cn(
          "flex min-h-0 w-full [--sidebar-width-icon:3rem]",
          className
        )}
        data-slot="sidebar-wrapper"
        {...props}
      />
    </TooltipProvider>
  );
}

// React's CSSProperties omits custom properties. The left width is inherited
// from the dashboard, and the docked right panel has its own width.
const rightSidebarStyle = {
  "--sidebar-width": SIDEBAR_RIGHT_WIDTH,
} as CSSProperties;

function Sidebar({
  side,
  open,
  onToggle,
  children,
}: {
  side: "left" | "right";
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  // Keep the panel hidden below md until the dashboard measures the window.
  const isNarrow = useAtomValue(isNarrowViewportAtom);
  const collapsible = side === "left" ? "icon" : "offcanvas";

  return (
    <div
      className={cn(
        "group text-sidebar-foreground",
        isNarrow ? "block" : "hidden md:block"
      )}
      data-collapsible={open ? "" : collapsible}
      data-side={side}
      data-slot="sidebar"
      data-state={open ? "expanded" : "collapsed"}
      style={side === "right" ? rightSidebarStyle : undefined}
    >
      <div
        className="relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[collapsible=offcanvas]:w-0"
        data-slot="sidebar-gap"
      />
      <div
        // Not `overflow-clip`: past the edge Safari hides what's in here but
        // still gives it a finger's scroll, and it lies over the hours.
        className={cn(
          "fixed top-(--header-height,0) bottom-0 z-10 flex h-[calc(100svh-var(--header-height,0))] w-(--sidebar-width) transition-[left,right,width] duration-200 ease-linear",
          side === "left"
            ? "left-0 border-r contain-paint group-data-[collapsible=icon]:w-(--sidebar-width-icon)"
            : "right-0 border-l group-data-[collapsible=offcanvas]:-right-(--sidebar-width)"
        )}
        data-slot="sidebar-container"
      >
        <div
          // The 1px border stays outside the lists so text doesn't rewrap
          // during a fold. Clipping keeps scrollIntoView from moving the rail.
          className={cn(
            "bg-sidebar flex size-full",
            side === "left"
              ? "min-w-[calc(var(--sidebar-width)-1px)] flex-row"
              : "flex-col"
          )}
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
        >
          {children}
          <button
            aria-label="Toggle Sidebar"
            className={cn(
              "hover:after:bg-sidebar-border absolute inset-y-0 z-20 hidden w-4 -translate-x-1/2 transition-all ease-linear after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] sm:flex",
              side === "left"
                ? "-right-4 cursor-w-resize group-data-[state=collapsed]:cursor-e-resize"
                : "hover:group-data-[collapsible=offcanvas]:bg-sidebar left-0 cursor-e-resize group-data-[collapsible=offcanvas]:-left-2 group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:cursor-w-resize group-data-[collapsible=offcanvas]:after:left-full"
            )}
            data-sidebar="rail"
            data-slot="sidebar-rail"
            onClick={onToggle}
            tabIndex={-1}
            title="Toggle Sidebar"
            type="button"
          />
        </div>
      </div>
    </div>
  );
}

function SidebarPanel({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "bg-sidebar text-sidebar-foreground flex h-full w-(--sidebar-width) flex-col",
        className
      )}
      data-slot="sidebar"
      {...props}
    />
  );
}

function SidebarInset({ className, ...props }: ComponentProps<"main">) {
  return (
    <main
      className={cn(
        "bg-background relative flex w-full flex-1 flex-col",
        className
      )}
      data-slot="sidebar-inset"
      {...props}
    />
  );
}

function SidebarHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-2 p-2", className)}
      data-sidebar="header"
      data-slot="sidebar-header"
      {...props}
    />
  );
}

function SidebarContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden",
        className
      )}
      data-sidebar="content"
      data-slot="sidebar-content"
      {...props}
    />
  );
}

function SidebarGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
      data-sidebar="group"
      data-slot="sidebar-group"
      {...props}
    />
  );
}

function SidebarGroupContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("w-full text-sm", className)}
      data-sidebar="group-content"
      data-slot="sidebar-group-content"
      {...props}
    />
  );
}

function SidebarMenu({ className, ...props }: ComponentProps<"ul">) {
  return (
    <ul
      className={cn("flex w-full min-w-0 flex-col gap-1", className)}
      data-sidebar="menu"
      data-slot="sidebar-menu"
      {...props}
    />
  );
}

function SidebarMenuItem({ className, ...props }: ComponentProps<"li">) {
  return (
    <li
      className={cn("relative", className)}
      data-sidebar="menu-item"
      data-slot="sidebar-menu-item"
      {...props}
    />
  );
}

function SidebarMenuButton({
  isActive,
  tooltip,
  ...props
}: Pick<ComponentProps<"button">, "children" | "onClick"> & {
  isActive: boolean;
  tooltip: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          className="text-muted-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground flex h-8 w-full items-center justify-center gap-0 overflow-hidden rounded-md px-0 py-2 text-left text-sm outline-hidden transition-[width,height,padding] group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! focus-visible:ring-2 data-[active=true]:font-medium [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0"
          data-active={isActive}
          data-sidebar="menu-button"
          data-slot="sidebar-menu-button"
          type="button"
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent align="center" side="right">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

export {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarPanel,
  SidebarProvider,
};
