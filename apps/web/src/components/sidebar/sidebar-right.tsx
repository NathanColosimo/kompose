"use client";

import { useAtomValue, useSetAtom } from "jotai";
import { Sidebar } from "@/components/ui/sidebar";
import {
  dashboardResponsiveLayoutAtom,
  sidebarRightViewAtom,
  toggleSidebarRightAtom,
} from "@/state/sidebar";

export function SidebarRight() {
  const responsiveLayout = useAtomValue(dashboardResponsiveLayoutAtom);
  const view = useAtomValue(sidebarRightViewAtom);
  const toggle = useSetAtom(toggleSidebarRightAtom);
  if (!responsiveLayout.canDockRightSidebar) {
    const overlayOpen = view === "overlay";
    return (
      <div
        aria-hidden={!overlayOpen}
        className="phone:hidden bg-sidebar text-sidebar-foreground fixed top-(--header-height,0) right-0 z-40 h-[calc(100svh-var(--header-height,0px))] w-screen border-l transition-transform duration-200 ease-linear"
        style={{
          pointerEvents: overlayOpen ? "auto" : "none",
          transform: overlayOpen ? "translateX(0%)" : "translateX(100%)",
        }}
      />
    );
  }

  return (
    <Sidebar onToggle={() => toggle()} open={view === "docked"} side="right" />
  );
}
