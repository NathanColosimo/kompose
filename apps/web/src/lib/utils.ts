import type { ClassValue } from "clsx";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Whether a draft or a confirmation is open, which moving the calendar could
 * throw away. Ordinary popovers (like the date picker) also have
 * role="dialog", but are safe to leave.
 */
export function hasOpenEditor() {
  return (
    document.querySelector(
      '[data-editor], [data-slot="dialog-content"], [role="alertdialog"]'
    ) !== null
  );
}
