// biome-ignore-all lint/performance/noNamespaceImport: Imported component
import * as Slot from "@rn-primitives/slot";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { Platform, Text as RNText, type Role } from "react-native";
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
        default: "",
        body: "",
        h1: cn(
          "text-center font-sans-semibold text-4xl tracking-tight",
          Platform.select({ web: "scroll-m-20 text-balance" })
        ),
        h2: cn(
          "border-border border-b pb-2 font-sans-semibold text-3xl tracking-tight",
          Platform.select({ web: "scroll-m-20 first:mt-0" })
        ),
        h3: cn(
          "font-sans-semibold text-2xl tracking-tight",
          Platform.select({ web: "scroll-m-20" })
        ),
        h4: cn(
          "font-sans-semibold text-xl tracking-tight",
          Platform.select({ web: "scroll-m-20" })
        ),
        heading: "font-sans-semibold text-4xl tracking-tight",
        title: "font-sans-semibold text-2xl tracking-tight",
        subtitle: "font-sans-semibold text-lg tracking-tight",
        p: "mt-3 leading-7 sm:mt-6",
        blockquote: "mt-4 border-l-2 pl-3 italic sm:mt-6 sm:pl-6",
        code: cn(
          "relative rounded bg-muted px-[0.3rem] py-[0.2rem] font-mono font-semibold text-sm"
        ),
        lead: "text-muted-foreground text-xl",
        large: "font-sans-semibold text-lg",
        small: "font-sans-medium text-sm leading-none",
        caption: "text-muted-foreground text-sm",
        muted: "text-muted-foreground text-sm",
        link: cn(
          "text-primary underline",
          Platform.select({ web: "underline-offset-4 hover:underline" })
        ),
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

type TextVariantProps = VariantProps<typeof textVariants>;
type TextVariant = NonNullable<TextVariantProps["variant"]>;

const ROLE: Partial<Record<TextVariant, Role>> = {
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  heading: "heading",
  blockquote: Platform.select({ web: "blockquote" as Role }),
  code: Platform.select({ web: "code" as Role }),
};

const ARIA_LEVEL: Partial<Record<TextVariant, string>> = {
  h1: "1",
  h2: "2",
  h3: "3",
  h4: "4",
};

function Text({
  className,
  asChild = false,
  variant = "default",
  ...props
}: React.ComponentProps<typeof RNText> &
  TextVariantProps &
  React.RefAttributes<RNText> & {
    asChild?: boolean;
  }) {
  const Component = asChild ? Slot.Text : RNText;
  return (
    <Component
      aria-level={variant ? ARIA_LEVEL[variant] : undefined}
      className={cn(textVariants({ variant }), className)}
      role={variant ? ROLE[variant] : undefined}
      {...props}
    />
  );
}

export { Text };
