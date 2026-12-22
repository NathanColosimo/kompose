import { createContext, use } from "react";
import { View } from "react-native";
import { cn } from "@/lib/utils";

/**
 * The item whose page is open in the inspector: a task's or a workout's id,
 * or an event's `eventKey`. Null on a phone, where the page covers them all.
 */
export const OpenItemContext = createContext<string | null>(null);

/**
 * Marks `item` while its page is open. A view of its own, so a page opening
 * draws only this again, not every row and block.
 */
export function OpenMark({
  className,
  item,
}: {
  className: string;
  item: string;
}) {
  return use(OpenItemContext) === item ? (
    <View className={cn("absolute", className)} pointerEvents="none" />
  ) : null;
}
