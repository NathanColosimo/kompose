import "react";

declare module "react" {
  /** Lets `style` set a CSS variable. */
  interface CSSProperties {
    // oxlint-disable-next-line typescript/consistent-indexed-object-style -- only an interface adds to React's
    [variable: `--${string}`]: number | string | undefined;
  }
}
