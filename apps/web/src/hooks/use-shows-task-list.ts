import { useAtomValue } from "jotai";
import { usePathname } from "next/navigation";
import { sidebarLeftNarrowOpenAtom } from "@/state/sidebar";

/**
 * Whether the phone layout shows the task list. The list is a page of
 * /dashboard: Settings takes its place, and going back shows it again.
 */
export function useShowsTaskList() {
  const isOpen = useAtomValue(sidebarLeftNarrowOpenAtom);
  return usePathname() === "/dashboard" && isOpen;
}
