"use client";

import { useAtomValue } from "jotai";
import type { ComponentProps, ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { isNarrowViewportAtom } from "@/state/sidebar";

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

function Sidebar({
  header,
  open,
  onToggle,
  children,
}: {
  header: ReactNode;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  // Keep the panel hidden below md until the dashboard measures the window.
  const isNarrow = useAtomValue(isNarrowViewportAtom);

  return (
    <div
      className={cn(
        // Folded, the rail is as wide as the Mac's window buttons above it.
        "group text-sidebar-foreground data-[state=collapsed]:[--sidebar-width-icon:max(3rem,calc(var(--window-controls-width)+0.5rem))]",
        isNarrow ? "block" : "hidden md:block"
      )}
      data-slot="sidebar"
      data-state={open ? "expanded" : "collapsed"}
    >
      <div
        className="relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear group-data-[state=collapsed]:w-(--sidebar-width-icon)"
        data-slot="sidebar-gap"
      />
      <div
        className="fixed inset-y-0 left-0 z-10 flex w-(--sidebar-width) overflow-clip border-r transition-[width] duration-200 ease-linear group-data-[state=collapsed]:w-(--sidebar-width-icon)"
        data-slot="sidebar-container"
      >
        <div
          // The 1px border stays outside the lists so text doesn't rewrap
          // during a fold. Clipping keeps scrollIntoView from moving the rail.
          className="bg-sidebar flex size-full min-w-[calc(var(--sidebar-width)-1px)] flex-col"
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
        >
          {header}
          <div className="flex min-h-0 flex-1">{children}</div>
          <button
            aria-label="Toggle Sidebar"
            className="hover:after:bg-sidebar-border absolute inset-y-0 -right-4 z-20 hidden w-4 -translate-x-1/2 cursor-w-resize transition-all ease-linear group-data-[state=collapsed]:cursor-e-resize after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] sm:flex"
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
        "flex min-h-0 flex-1 flex-col gap-2 overflow-auto",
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
          className="text-muted-foreground ring-sidebar-ring hover:bg-sidebar-accent hover:text-sidebar-accent-foreground active:bg-sidebar-accent active:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground flex h-8 w-full items-center justify-center gap-0 overflow-hidden rounded-md px-0 py-2 text-left text-sm outline-hidden @[5rem]/rail:h-auto @[5rem]/rail:flex-col @[5rem]/rail:gap-1 @[5rem]/rail:py-1.5 focus-visible:ring-2 data-[active=true]:font-medium [&>svg]:size-4 [&>svg]:shrink-0"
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
