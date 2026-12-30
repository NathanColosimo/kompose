import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";
import type * as React from "react";
import { Platform, Text as RNText } from "react-native";
import { cn } from "@/lib/utils";

const textVariants = cva(
  cn(
    "text-foreground font-sans text-base",
    Platform.select({
      web: "select-text",
    })
  ),
  {
    variants: {
      variant: {
        title: "font-sans-semibold text-2xl tracking-tight",
        caption: "text-muted-foreground text-sm",
      },
    },
  }
);

function Text({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof RNText> &
  VariantProps<typeof textVariants> &
  React.RefAttributes<RNText>) {
  return (
    <RNText className={cn(textVariants({ variant }), className)} {...props} />
  );
}

export { Text };
