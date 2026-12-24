import { useKeyboardHeight } from "@/hooks/use-keyboard-height";

/** Made shorter, a scroll view keeps the field being typed in on screen. */
export const useKeyboardRoom = () => useKeyboardHeight();
