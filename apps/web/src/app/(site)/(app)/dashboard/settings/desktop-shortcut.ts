import type { Platform } from "@/app/(site)/(marketing)/download/platform";

/** What a key press says about itself; both React's and the DOM's events fit. */
type KeyPress = Pick<
  KeyboardEvent,
  "altKey" | "code" | "ctrlKey" | "key" | "metaKey" | "shiftKey"
>;

/** "CommandOrControl+Shift+K" as the keys are written on this system. */
export function shortcutLabel(accelerator: string, platform: Platform | null) {
  const names: Record<string, string> =
    platform === "mac"
      ? { Alt: "⌥", CommandOrControl: "⌘", Control: "⌃", Shift: "⇧" }
      : {
          CommandOrControl: "Ctrl",
          Control: "Ctrl",
          Super: platform === "windows" ? "Win" : "Super",
        };
  return accelerator
    .split("+")
    .map((key) => names[key] ?? key)
    .join(platform === "mac" ? "" : "+");
}

/** Electron's names for keys without a letter or digit, by `event.code`. */
const NAMED_KEYS: Record<string, string> = {
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  Backquote: "`",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Enter: "Enter",
  Equal: "=",
  Minus: "-",
  Period: ".",
  Quote: "'",
  Semicolon: ";",
  Slash: "/",
  Space: "Space",
};
const LETTER = /^[a-z]$/iu;
const LETTER_OR_DIGIT_CODE = /^(?:Key|Digit)(?<name>.)$/u;
const FUNCTION_KEY = /^F\d{1,2}$/u;

function mainKey({ code, key }: KeyPress, platform: Platform | null) {
  // Windows and Linux register the key with this letter on it, macOS the key
  // in this letter's place on a US keyboard.
  if (platform !== "mac" && LETTER.test(key)) {
    return key.toUpperCase();
  }
  if (FUNCTION_KEY.test(code)) {
    return code;
  }
  return LETTER_OR_DIGIT_CODE.exec(code)?.groups?.name ?? NAMED_KEYS[code];
}

/**
 * The modifiers held and, once they're pressed with another key, the whole
 * shortcut. Shift alone isn't enough: it would take a capital from every app.
 */
export function pressedShortcut(event: KeyPress, platform: Platform | null) {
  const isMac = platform === "mac";
  const modifiers = [
    (isMac ? event.metaKey : event.ctrlKey) && "CommandOrControl",
    isMac && event.ctrlKey && "Control",
    !isMac && event.metaKey && "Super",
    event.altKey && "Alt",
  ].filter((name) => name !== false);
  const held = [...modifiers, ...(event.shiftKey ? ["Shift"] : [])];
  const key = mainKey(event, platform);
  return {
    accelerator: modifiers.length > 0 && key ? [...held, key].join("+") : null,
    held: held.join("+"),
  };
}
