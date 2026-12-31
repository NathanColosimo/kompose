import type React from "react";
import Animated from "react-native-reanimated";
import { Text } from "@/components/ui/text";
import { useSurfaceClass } from "@/lib/layout";
import { plural } from "@/lib/time-format";
import { cn } from "@/lib/utils";

type AnimatedViewProps = React.ComponentProps<typeof Animated.View>;

export function TaskSectionHeading({
  count,
  exiting,
  layout,
  title,
  tone,
}: {
  count: number;
  exiting?: AnimatedViewProps["exiting"];
  layout?: AnimatedViewProps["layout"];
  title: string;
  tone?: "done" | "overdue";
}) {
  const surface = useSurfaceClass();
  return (
    <Animated.View
      accessibilityLabel={`${title}, ${plural(count, "task")}`}
      accessibilityRole="header"
      accessible
      className={cn(surface, "flex-row items-baseline gap-1.5 px-4 pt-6 pb-1")}
      exiting={exiting}
      layout={layout}
    >
      <Text
        className={cn(
          "font-sans-medium shrink text-[15px]",
          tone === "overdue" ? "text-destructive" : "text-muted-foreground"
        )}
      >
        {title}
      </Text>
      <Text className="text-muted-foreground text-[13px]">{count}</Text>
    </Animated.View>
  );
}
