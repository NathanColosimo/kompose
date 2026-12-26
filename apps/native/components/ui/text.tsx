import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { Platform, Text as RNText } from "react-native";
import { cn } from "@/lib/utils";

const textVariants = cva(
  cn(
    "font-sans text-base text-foreground",
    Platform.select({
      web: "select-text",
    })
  ),
  {
    variants: {
      variant: {
        body: "",
        heading: "font-sans-semibold text-4xl tracking-tight",
        title: "font-sans-semibold text-2xl tracking-tight",
        subtitle: "font-sans-semibold text-lg tracking-tight",
        caption: "text-muted-foreground text-sm",
        link: cn(
          "text-primary underline",
          Platform.select({ web: "underline-offset-4 hover:underline" })
        ),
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
    <RNText
      className={cn(textVariants({ variant }), className)}
      role={variant === "heading" ? "heading" : undefined}
      {...props}
    />
  );
}

export { Text };
